/** Host errors may contain filesystem paths. Expose only actionable states. */
export function documentIssue(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (
    /另一处修改已保存|已被外部修改|不能用旧版本覆盖|请重新读取文稿/.test(
      message,
    )
  )
    return "conflict";
  if (
    /ENOSPC|EDQUOT|空间不足/.test(message) ||
    (error instanceof Error && error.name === "QuotaExceededError")
  )
    return "space";
  if (/EACCES|EPERM|EROFS/.test(message)) return "permission";
  if (
    /\b(EBUSY|EAGAIN|EMFILE|ENFILE)\b|文稿包(仍在修改|正在被修改)/.test(message)
  )
    return "busy";
  return "failed";
}

export type DocumentIssue = ReturnType<typeof documentIssue>;
