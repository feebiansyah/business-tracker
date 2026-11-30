export type WlSpendModalCloseSource = "overlay" | "content" | "close-button" | "keydown";

export function modalShouldClose(source: WlSpendModalCloseSource, key?: string) {
  return source === "overlay" || source === "close-button" || (source === "keydown" && key === "Escape");
}

export function modalScrollLockStyles() {
  return { overflow: "hidden" } as const;
}
