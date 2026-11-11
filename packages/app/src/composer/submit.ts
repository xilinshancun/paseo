import { i18n } from "@/i18n/i18next";

export type AgentInputSubmitResult = "noop" | "queued" | "submitted" | "canceled" | "failed";
export type ComposerSendResult = void | { canceled?: boolean };

export interface AgentInputSubmitActionInput<TAttachment> {
  message: string;
  attachments: TAttachment[];
  hasExternalContent?: boolean;
  allowEmptySubmit?: boolean;
  submitBehavior?: "clear" | "preserve-and-lock";
  forceSend?: boolean;
  isAgentRunning: boolean;
  canSubmit: boolean;
  queueMessage: (input: { message: string; attachments: TAttachment[] }) => void;
  submitMessage: (input: {
    message: string;
    attachments: TAttachment[];
  }) => Promise<ComposerSendResult>;
  clearDraft: (lifecycle: "sent" | "abandoned") => void;
  setUserInput: (text: string) => void;
  setAttachments: (attachments: TAttachment[]) => void;
  setSendError: (message: string | null) => void;
  setIsProcessing: (isProcessing: boolean) => void;
  canRestoreDraft?: () => boolean;
  retainCanceledDraft?: (input: { message: string; attachments: TAttachment[] }) => void;
  onCanceled?: () => void;
  onSubmitError?: (error: unknown) => void;
  failedToSendMessage?: string;
}

export async function submitAgentInput<TAttachment>(
  input: AgentInputSubmitActionInput<TAttachment>,
): Promise<AgentInputSubmitResult> {
  const trimmedMessage = input.message.trim();
  const attachments = input.attachments;
  const shouldClearOnSubmit = input.submitBehavior !== "preserve-and-lock";

  if (
    !trimmedMessage &&
    attachments.length === 0 &&
    !input.hasExternalContent &&
    !input.allowEmptySubmit
  ) {
    return "noop";
  }

  if (!input.canSubmit) {
    return "noop";
  }

  if (input.isAgentRunning && !input.forceSend) {
    input.queueMessage({ message: trimmedMessage, attachments });
    if (shouldClearOnSubmit) {
      input.setUserInput("");
      input.setAttachments([]);
    }
    return "queued";
  }

  // Clear immediately so the submitted timeline row and composer state stay in sync.
  if (shouldClearOnSubmit) {
    input.setUserInput("");
    input.setAttachments([]);
  }
  input.setSendError(null);
  input.setIsProcessing(true);

  try {
    const result = await input.submitMessage({ message: trimmedMessage, attachments });
    if (result?.canceled) {
      restoreSubmittedDraft(input, true);
      input.onCanceled?.();
      return "canceled";
    }
    if (!shouldClearOnSubmit || canRestoreSubmittedDraft(input)) {
      input.clearDraft("sent");
    }
    return "submitted";
  } catch (error) {
    input.onSubmitError?.(error);
    restoreSubmittedDraft(input, false);
    input.setSendError(
      error instanceof Error
        ? error.message
        : (input.failedToSendMessage ?? i18n.t("composer.errors.failedToSend")),
    );
    return "failed";
  } finally {
    input.setIsProcessing(false);
  }
}

function canRestoreSubmittedDraft<TAttachment>(input: AgentInputSubmitActionInput<TAttachment>) {
  return input.canRestoreDraft?.() ?? true;
}

function restoreSubmittedDraft<TAttachment>(
  input: AgentInputSubmitActionInput<TAttachment>,
  canceled: boolean,
): void {
  if (input.submitBehavior === "preserve-and-lock") return;
  const message = input.message.trim();
  if (canRestoreSubmittedDraft(input)) {
    input.setUserInput(message);
    input.setAttachments(input.attachments);
  } else if (canceled) {
    input.retainCanceledDraft?.({ message, attachments: input.attachments });
  }
}
