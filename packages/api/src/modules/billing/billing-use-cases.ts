import DodoPayments from "dodopayments";
import { Effect } from "effect";

import { InsufficientKuaisError } from "../../services/errors";
import { KuaiAccounts } from "../../services/kuai-accounts";

type User = { email: string; name: string };

export const createCustomerPortalSession = Effect.fn("createCustomerPortalSession")(
  function* (input: { user: User; returnUrl: string }) {
    const accounts = yield* KuaiAccounts;
    const customer = yield* accounts.getOrCreateCustomer(input.user);
    const session = yield* accounts.createPortalSession(customer.customer_id, input.returnUrl);

    return { url: session.link };
  },
);

export const getKuaiAccount = Effect.fn("getKuaiAccount")(function* (email: string) {
  const accounts = yield* KuaiAccounts;
  const customer = yield* accounts.findCustomer(email);

  if (!customer) {
    return {
      customer: null,
      balance: { balance: 0, overage: 0, unit: "Kuais" },
      ledger: [],
      payments: [],
    };
  }

  const { balance, ledger, payments } = yield* Effect.all(
    {
      balance: accounts.getBalance(customer.customer_id),
      // The store page is still useful without the ledger.
      ledger: accounts.listLedger(customer.customer_id).pipe(
        Effect.tapError((error) => Effect.logWarning("Could not load the Kuai ledger", error)),
        Effect.catchTag("ProviderError", () => Effect.succeed([])),
      ),
      payments: accounts.listPayments(customer.customer_id),
    },
    { concurrency: "unbounded" },
  );

  return {
    customer: { id: customer.customer_id, email: customer.email, name: customer.name },
    balance,
    ledger,
    payments,
  };
});

const ensureBalance = Effect.fnUntraced(function* (customerId: string, amount: number) {
  const accounts = yield* KuaiAccounts;
  const { balance } = yield* accounts.getBalance(customerId);

  if (balance < amount) return yield* new InsufficientKuaisError({ required: amount, balance });
});

export const assertEnoughKuais = Effect.fn("assertEnoughKuais")(function* (input: {
  amount: number;
  user: User;
}) {
  const accounts = yield* KuaiAccounts;
  const customer = yield* accounts.getOrCreateCustomer(input.user);

  yield* ensureBalance(customer.customer_id, input.amount);
});

/**
 * Safe to retry with the same key. It does not check the balance first, because after a
 * successful debit a retry would compare the amount with the balance that is left.
 */
export const debitKuais = Effect.fn("debitKuais")(function* (input: {
  amount: number;
  idempotencyKey: string;
  reason: string;
  user: User;
}) {
  if (input.amount <= 0) return;

  const accounts = yield* KuaiAccounts;
  const customer = yield* accounts.getOrCreateCustomer(input.user);

  yield* accounts
    .debit({
      amount: input.amount,
      customerId: customer.customer_id,
      idempotencyKey: input.idempotencyKey,
      reason: input.reason,
    })
    .pipe(
      Effect.catchIf(
        (error) => error.cause instanceof DodoPayments.BadRequestError,
        // Dodo answers 400 when the balance is too low. Prefer our own message for that.
        (error) =>
          ensureBalance(customer.customer_id, input.amount).pipe(
            Effect.andThen(Effect.fail(error)),
          ),
      ),
    );
});
