import { dodoPayments } from "@handeck/auth";
import { env } from "@handeck/env/server";
import DodoPayments from "dodopayments";
import { Context, Effect, Layer } from "effect";

import { providerFailure } from "./errors";

const KUAI_LEDGER_PAGE_SIZE = 10;
const PAYMENT_HISTORY_PAGE_SIZE = 10;

type Customer = { email: string; name: string };

type Debit = {
  amount: number;
  customerId: string;
  idempotencyKey: string;
  reason: string;
};

function parseCreditAmount(amount: string | null | undefined) {
  const value = Number(amount ?? 0);
  return Number.isFinite(value) ? value : 0;
}

const dodo = <A>(operation: string, run: (signal: AbortSignal) => PromiseLike<A>) =>
  Effect.tryPromise({ try: run, catch: providerFailure("dodo", operation) }).pipe(
    Effect.withSpan(`KuaiAccounts.${operation}`),
  );

const findCustomer = (email: string) =>
  dodo("findCustomer", (signal) =>
    dodoPayments.customers.list({ email, page_size: 1 }, { signal }),
  ).pipe(Effect.map((customers) => customers.items[0] ?? null));

const getOrCreateCustomer = Effect.fnUntraced(function* ({ email, name }: Customer) {
  const customer = yield* findCustomer(email);
  if (customer) return customer;

  return yield* dodo("createCustomer", (signal) =>
    dodoPayments.customers.create({ email, name }, { signal }),
  );
});

const getBalance = Effect.fnUntraced(function* (customerId: string) {
  const entitlements = yield* dodo("getBalance", (signal) =>
    dodoPayments.customers.listCreditEntitlements(customerId, { signal }),
  );
  const kuais = entitlements.items.find(
    (entitlement) =>
      entitlement.credit_entitlement_id === env.DODO_PAYMENTS_KUAI_CREDIT_ENTITLEMENT_ID,
  );

  return {
    balance: parseCreditAmount(kuais?.balance),
    overage: parseCreditAmount(kuais?.overage),
    unit: kuais?.unit ?? "Kuais",
  };
});

const listLedger = (customerId: string) =>
  dodo("listLedger", (signal) =>
    dodoPayments.creditEntitlements.balances.listLedger(
      customerId,
      {
        credit_entitlement_id: env.DODO_PAYMENTS_KUAI_CREDIT_ENTITLEMENT_ID,
        page_size: KUAI_LEDGER_PAGE_SIZE,
        page_number: 0,
      },
      { signal },
    ),
  ).pipe(
    Effect.map((ledger) =>
      ledger.items.map((entry) => ({
        id: entry.id,
        amount: parseCreditAmount(entry.amount),
        balanceAfter: parseCreditAmount(entry.balance_after),
        createdAt: entry.created_at,
        description: entry.description ?? null,
        isCredit: entry.is_credit,
        transactionType: entry.transaction_type,
        referenceId: entry.reference_id ?? null,
        referenceType: entry.reference_type ?? null,
      })),
    ),
  );

const listPayments = (customerId: string) =>
  dodo("listPayments", (signal) =>
    dodoPayments.payments.list(
      {
        customer_id: customerId,
        page_size: PAYMENT_HISTORY_PAGE_SIZE,
        page_number: 0,
        status: "succeeded",
      },
      { signal },
    ),
  ).pipe(
    Effect.map((payments) =>
      payments.items.map((payment) => ({
        id: payment.payment_id,
        amount: payment.total_amount,
        currency: payment.currency,
        createdAt: payment.created_at,
        invoiceUrl: payment.invoice_url ?? null,
        method: payment.payment_method ?? payment.payment_method_type ?? null,
        status: payment.status ?? null,
      })),
    ),
  );

const createPortalSession = (customerId: string, returnUrl: string) =>
  dodo("createPortalSession", (signal) =>
    dodoPayments.customers.customerPortal.create(customerId, { return_url: returnUrl }, { signal }),
  );

/**
 * Safe to retry with the same key. Dodo answers 409 when it already recorded the entry,
 * and it rejects a debit larger than the balance.
 */
const debit = ({ amount, customerId, idempotencyKey, reason }: Debit) =>
  dodo("debit", (signal) =>
    dodoPayments.creditEntitlements.balances.createLedgerEntry(
      customerId,
      {
        credit_entitlement_id: env.DODO_PAYMENTS_KUAI_CREDIT_ENTITLEMENT_ID,
        amount: String(amount),
        entry_type: "debit",
        reason,
        idempotency_key: idempotencyKey,
      },
      { signal },
    ),
  ).pipe(
    Effect.asVoid,
    Effect.catchIf(
      (error) => error.cause instanceof DodoPayments.ConflictError,
      () => Effect.void,
    ),
  );

const kuaiAccounts = {
  findCustomer,
  getOrCreateCustomer,
  getBalance,
  listLedger,
  listPayments,
  createPortalSession,
  debit,
};

export class KuaiAccounts extends Context.Service<KuaiAccounts, typeof kuaiAccounts>()(
  "@handeck/api/KuaiAccounts",
) {
  static readonly layer = Layer.succeed(KuaiAccounts, kuaiAccounts);
}
