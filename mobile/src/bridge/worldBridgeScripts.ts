import type { ColorScheme } from '../theme';
import type {
  BiomeFocusId,
  CameraAction,
  ShellToWorldMessage,
} from './messages';

/**
 * Injected before WebView content runs so:
 * 1. Single-finger orbit drag & two-finger pinch-zoom reach Three.js <canvas>
 *    without iOS WKWebView / Android WebView page-scroll, callout, or zoom hijacking.
 * 2. The internal greybox debug #hud text stays hidden under the polished RN HUD.
 * 3. Shell camera helper chips (reset / zoom +/- / biome quick-jumps) work both
 *    natively if world listens to `shell:camera` AND via gentle pointer/wheel
 *    fallback on <canvas> if world has not registered `__ecobiteHandlesCamera`.
 */
export const WORLD_WEBVIEW_BOOTSTRAP_JS = `
(function() {
  try {
    var style = document.createElement('style');
    style.textContent = [
      'html, body, #app, canvas {',
      '  touch-action: none !important;',
      '  -webkit-touch-callout: none !important;',
      '  -webkit-user-select: none !important;',
      '  user-select: none !important;',
      '  overscroll-behavior: none !important;',
      '  -webkit-tap-highlight-color: transparent !important;',
      '}',
      '#hud { display: none !important; }'
    ].join('\\n');
    (document.head || document.documentElement).appendChild(style);

    var blockBrowserZoom = function(e) {
      if (e && typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
    };
    document.addEventListener('gesturestart', blockBrowserZoom, { passive: false });
    document.addEventListener('gesturechange', blockBrowserZoom, { passive: false });
    document.addEventListener('gestureend', blockBrowserZoom, { passive: false });
    document.addEventListener('contextmenu', blockBrowserZoom, { passive: false });

    var origSetCapture = Element.prototype.setPointerCapture;
    if (origSetCapture) {
      Element.prototype.setPointerCapture = function(id) {
        if (id === 9991 || id === 9992) return;
        try { origSetCapture.call(this, id); } catch (_) {}
      };
    }

    var camState = { yawPx: 0, pitchPx: 0, zoomSteps: 0 };
    var dispatchOrbitDelta = function(canvas, dx, dy) {
      if (!canvas || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) return;
      var rect = canvas.getBoundingClientRect();
      var cx = rect.left + rect.width * 0.5;
      var cy = rect.top + rect.height * 0.5;
      var steps = 6;
      canvas.dispatchEvent(new PointerEvent('pointerdown', {
        pointerId: 9991, clientX: cx, clientY: cy, bubbles: true
      }));
      for (var i = 1; i <= steps; i++) {
        canvas.dispatchEvent(new PointerEvent('pointermove', {
          pointerId: 9991,
          clientX: cx + (dx * i) / steps,
          clientY: cy + (dy * i) / steps,
          bubbles: true
        }));
      }
      canvas.dispatchEvent(new PointerEvent('pointerup', {
        pointerId: 9991, clientX: cx + dx, clientY: cy + dy, bubbles: true
      }));
      camState.yawPx += dx;
      camState.pitchPx += dy;
    };

    var dispatchWheelSteps = function(canvas, steps) {
      if (!canvas || steps === 0) return;
      canvas.dispatchEvent(new WheelEvent('wheel', {
        deltaY: steps * 95,
        ctrlKey: true,
        bubbles: true,
        cancelable: true
      }));
      camState.zoomSteps += steps;
    };

    window.__ecobiteShellCameraFallback = function(action, biome) {
      if (window.__ecobiteHandlesCamera) return;
      var canvas = document.querySelector('canvas');
      if (!canvas) return;
      if (action === 'zoomIn') {
        dispatchWheelSteps(canvas, -1);
        return;
      }
      if (action === 'zoomOut') {
        dispatchWheelSteps(canvas, 1);
        return;
      }
      if (action === 'reset') {
        dispatchOrbitDelta(canvas, -camState.yawPx, -camState.pitchPx);
        dispatchWheelSteps(canvas, -camState.zoomSteps);
        camState.yawPx = 0;
        camState.pitchPx = 0;
        camState.zoomSteps = 0;
        return;
      }
      if (action === 'focusBiome') {
        var targets = {
          forest: { yawPx: 36, pitchPx: -8, zoom: 0 },
          lake: { yawPx: -150, pitchPx: 14, zoom: -1 },
          mountains: { yawPx: 195, pitchPx: -32, zoom: 1 },
          volcano: { yawPx: 135, pitchPx: 18, zoom: -1 }
        };
        var t = targets[biome || 'forest'] || targets.forest;
        dispatchOrbitDelta(canvas, t.yawPx - camState.yawPx, t.pitchPx - camState.pitchPx);
        dispatchWheelSteps(canvas, t.zoom - camState.zoomSteps);
      }
    };
  } catch (_) {}
})();
true;
`;

/**
 * Runs before the world page's own script, so the world's overlays are drawn in the
 * right theme from their first frame. Later changes go over the bridge as `shell:theme`.
 */
export function buildThemePreloadScript(scheme: ColorScheme): string {
  return `window.__ecobiteTheme = ${JSON.stringify(scheme === 'dark' ? 'dark' : 'light')}; true;`;
}

export function buildCameraFallbackScript(
  action: CameraAction,
  biome?: BiomeFocusId,
): string {
  return `if (window.__ecobiteShellCameraFallback) { window.__ecobiteShellCameraFallback(${JSON.stringify(
    action,
  )}, ${JSON.stringify(biome ?? null)}); } true;`;
}

export function buildShellDispatchScript(message: ShellToWorldMessage): string {
  const dispatchJs = `try { window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(
    JSON.stringify(message),
  )} })); } catch (_) {}`;
  const extraJs =
    message.type === 'shell:camera'
      ? buildCameraFallbackScript(message.action, message.biome)
      : 'true;';
  return `${dispatchJs} ${extraJs}`;
}
