import z from "zod";

import { protectedProcedure } from "../../index";
import { runApi } from "../../services/runtime";
import {
  addWordsToTemplate,
  createTemplate,
  findOwnedTemplate,
  getTemplateWords,
  listTemplateMembership,
  listTemplates,
  removeTemplate,
  removeWordsFromTemplate,
  toggleWordInTemplate,
} from "./template-use-cases";

const MAX_TEMPLATE_WORD_BATCH_SIZE = 500;

const templateInputSchema = z.object({ templateId: z.uuid() });

const templateWordIdsInputSchema = z.object({
  templateId: z.uuid(),
  wordIds: z.array(z.uuid()).min(1).max(MAX_TEMPLATE_WORD_BATCH_SIZE),
});

export const templateRouter = {
  create: protectedProcedure
    .input(
      z.object({
        id: z.uuid(),
        name: z.string(),
      }),
    )
    .handler(({ input, context }) =>
      runApi(createTemplate({ ...input, userId: context.session.user.id })),
    ),

  getById: protectedProcedure
    .input(templateInputSchema)
    .handler(({ input, context }) =>
      runApi(findOwnedTemplate({ ...input, userId: context.session.user.id })),
    ),

  listForCurrentUser: protectedProcedure.handler(({ context }) =>
    runApi(listTemplates(context.session.user.id)),
  ),

  remove: protectedProcedure
    .input(templateInputSchema)
    .handler(({ input, context }) =>
      runApi(removeTemplate({ ...input, userId: context.session.user.id })),
    ),

  getWords: protectedProcedure
    .input(templateInputSchema)
    .handler(({ input, context }) =>
      runApi(getTemplateWords({ ...input, userId: context.session.user.id })),
    ),

  listMembershipForWord: protectedProcedure
    .input(z.object({ wordId: z.uuid() }))
    .handler(({ input, context }) =>
      runApi(listTemplateMembership({ ...input, userId: context.session.user.id })),
    ),

  addWordsToTemplate: protectedProcedure
    .input(templateWordIdsInputSchema)
    .handler(({ input, context }) =>
      runApi(addWordsToTemplate({ ...input, userId: context.session.user.id })),
    ),

  removeWordsFromTemplate: protectedProcedure
    .input(templateWordIdsInputSchema)
    .handler(({ input, context }) =>
      runApi(removeWordsFromTemplate({ ...input, userId: context.session.user.id })),
    ),

  toggleWordInTemplate: protectedProcedure
    .input(
      z.object({
        templateId: z.uuid(),
        wordId: z.uuid(),
      }),
    )
    .handler(({ input, context }) =>
      runApi(toggleWordInTemplate({ ...input, userId: context.session.user.id })),
    ),
};
