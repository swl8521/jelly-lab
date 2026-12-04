import { memo } from "react";
import { jellyAppearances } from "../objects/Jelly";
import { hexOf } from "../objects/colorPreview";

interface JellyColorMenuProps {
  x: number;
  y: number;
  onPick: (color: number) => void;
  onClose: () => void;
  /** Rendered under the swatches; the lab puts its delete button here. */
  children?: React.ReactNode;
}

/**
 * The palette that opens on a right click.
 *
 * Shared by the lab and the room: the lab paints its own jelly, the room asks
 * the server to paint it for everyone, and only the colour that was picked is
 * reported either way.
 */
export const JellyColorMenu = memo(function JellyColorMenu(
  { x, y, onPick, onClose, children }: JellyColorMenuProps,
) {
  return (
    <>
      {/* Clicking anywhere else closes the menu. */}
      <div className="context-backdrop" onPointerDown={onClose} />
      <div
        className="jelly-context-menu"
        style={{ left: x, top: y }}
        role="menu"
        aria-label="젤리 색 고르기"
      >
        <p className="context-title">색 바꾸기</p>
        <div className="color-options">
          {jellyAppearances.map((appearance) => (
            <button
              key={appearance.label}
              type="button"
              role="menuitem"
              className="color-swatch"
              style={{ background: hexOf(appearance.color) }}
              onClick={() => {
                onPick(appearance.color);
                onClose();
              }}
            >
              <span className="visually-hidden">{appearance.label}</span>
            </button>
          ))}
          <label className="color-swatch color-custom" title="직접 고르기">
            <input
              type="color"
              value={hexOf(jellyAppearances[0].color)}
              onChange={(event) => onPick(Number.parseInt(event.target.value.slice(1), 16))}
            />
            <span className="visually-hidden">직접 고르기</span>
          </label>
        </div>
        {children}
      </div>
    </>
  );
});
