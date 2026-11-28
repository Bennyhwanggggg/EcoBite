/** In-WebView HUD stub — diet/food/health/insights sheets come later. */
export function setHudText(text: string): void {
  const el = document.getElementById('hud');
  if (el) el.textContent = text;
}
