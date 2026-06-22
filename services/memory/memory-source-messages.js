export function collectDialogueMessages(messages) {
  return Array.isArray(messages)
    ? messages
        .filter((message) => {
          return (
            message &&
            ["user", "assistant"].includes(message.role) &&
            typeof message.content === "string"
          );
        })
        .map((message) => ({
          role: message.role,
          content: message.content,
        }))
    : [];
}
