export function hasContext(provider) {
  if (!provider) {
    return false;
  }

  if (typeof provider.hasContext === "function") {
    return Boolean(provider.hasContext());
  }

  return Boolean(provider.getContextMessage?.());
}

export function getContextMessage(provider) {
  if (!provider || !hasContext(provider)) {
    return null;
  }

  if (typeof provider.getContextMessages === "function") {
    const messages = provider.getContextMessages();
    return Array.isArray(messages) ? messages[0] || null : null;
  }

  return provider.getContextMessage();
}

export function getContextStats(provider) {
  if (!provider) {
    return null;
  }

  return typeof provider.getStats === "function" ? provider.getStats() : null;
}

export function collectContextMessages(providers, options = {}) {
  return (providers || [])
    .flatMap((provider) => {
      if (!provider || !hasContext(provider)) {
        return [];
      }

      if (typeof provider.getContextMessages === "function") {
        const messages = provider.getContextMessages(options);
        return Array.isArray(messages) ? messages.filter(Boolean) : [];
      }

      const message = provider.getContextMessage?.(options);
      return message ? [message] : [];
    })
    .filter(Boolean);
}
