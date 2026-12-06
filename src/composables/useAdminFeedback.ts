import { useDialog, useMessage } from 'naive-ui'
import { useI18n } from 'vue-i18n'

export interface ConfirmOptions {
  title: string
  content: string
  positiveText?: string
}

/** Naive UI based replacement for the old toast + window.confirm helpers (admin only). */
export function useAdminFeedback() {
  const message = useMessage()
  const dialog = useDialog()
  const { t } = useI18n()

  function confirm(opts: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
      dialog.warning({
        title: opts.title,
        content: opts.content,
        positiveText: opts.positiveText ?? t('common.confirm'),
        negativeText: t('common.cancel'),
        maskClosable: true,
        onPositiveClick: () => resolve(true),
        onNegativeClick: () => resolve(false),
        onClose: () => resolve(false),
        onMaskClick: () => resolve(false),
        onEsc: () => resolve(false),
      })
    })
  }

  return {
    success: (msg: string) => message.success(msg),
    error: (msg: string) => message.error(msg, { duration: 5000 }),
    info: (msg: string) => message.info(msg),
    confirm,
  }
}
