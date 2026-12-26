import { getAppOrigin } from "@handeck/env/server";

import { protectedProcedure } from "../../index";
import { runApi } from "../../services/runtime";
import { createCustomerPortalSession, getKuaiAccount } from "./billing-use-cases";

export const billingRouter = {
  createCustomerPortalSession: protectedProcedure.handler(({ context }) =>
    runApi(
      createCustomerPortalSession({
        user: context.session.user,
        returnUrl: `${getAppOrigin()}/store`,
      }),
    ),
  ),

  getKuaiAccount: protectedProcedure.handler(({ context }) =>
    runApi(getKuaiAccount(context.session.user.email)),
  ),
};
