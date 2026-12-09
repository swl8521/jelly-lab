/** A short release clicks; dragging, holding and multiple fingers never walk. */
export class ClickWalk {
  private pointers = new Set<number>();
  private press: { id: number; x: number; y: number; at: number } | null = null;

  down(id: number, x: number, y: number, at: number): void {
    this.pointers.add(id);
    this.press = this.pointers.size === 1 ? { id, x, y, at } : null;
  }

  move(id: number, x: number, y: number): void {
    if (this.press?.id === id && Math.hypot(x - this.press.x, y - this.press.y) > 12) this.press = null;
  }

  up(id: number, x: number, y: number, at: number): { x: number; y: number } | null {
    this.move(id, x, y);
    const press = this.press;
    this.pointers.delete(id);
    if (press?.id !== id) return null;
    this.press = null;
    return at - press.at <= 450 ? { x, y } : null;
  }

  cancel(): void {
    this.pointers.clear();
    this.press = null;
  }
}
