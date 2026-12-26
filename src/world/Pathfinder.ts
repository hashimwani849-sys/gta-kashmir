import type { KashmirMapData } from '../types/game';

export class RoadPathfinder {
  private adj = new Map<number, { to: number; len: number }[]>();

  constructor(private map: KashmirMapData) {
    for (const e of map.graph.edges) {
      if (!this.adj.has(e.a)) this.adj.set(e.a, []);
      if (!this.adj.has(e.b)) this.adj.set(e.b, []);
      this.adj.get(e.a)!.push({ to: e.b, len: e.len });
      this.adj.get(e.b)!.push({ to: e.a, len: e.len });
    }
  }

  public nearestNode(x: number, z: number): number {
    let best = 0;
    let bestD = Infinity;
    for (const n of this.map.graph.nodes) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bestD) { bestD = d; best = n.id; }
    }
    return best;
  }

  public findRoute(sx: number, sz: number, tx: number, tz: number): [number, number][] {
    const nodes = this.map.graph.nodes;
    if (nodes.length === 0) return [[sx, sz], [tx, tz]];
    const start = this.nearestNode(sx, sz);
    const goal = this.nearestNode(tx, tz);
    if (start === goal) return [[sx, sz], [tx, tz]];

    const gx = nodes[goal].x, gz = nodes[goal].z;
    const gScore = new Map<number, number>([[start, 0]]);
    const cameFrom = new Map<number, number>();
    const open: { id: number; f: number }[] = [{ id: start, f: Math.hypot(nodes[start].x - gx, nodes[start].z - gz) }];
    const closed = new Set<number>();

    let iter = 0;
    while (open.length > 0 && iter++ < 4000) {
      open.sort((a, b) => a.f - b.f);
      const cur = open.shift()!.id;
      if (cur === goal) {
        const pts: [number, number][] = [[tx, tz]];
        let k: number | undefined = goal;
        while (k !== undefined) {
          pts.push([nodes[k].x, nodes[k].z]);
          k = cameFrom.get(k);
        }
        pts.push([sx, sz]);
        return pts.reverse();
      }
      closed.add(cur);
      const curG = gScore.get(cur) ?? Infinity;
      for (const edge of this.adj.get(cur) || []) {
        if (closed.has(edge.to)) continue;
        const tent = curG + edge.len;
        if (tent < (gScore.get(edge.to) ?? Infinity)) {
          cameFrom.set(edge.to, cur);
          gScore.set(edge.to, tent);
          open.push({ id: edge.to, f: tent + Math.hypot(nodes[edge.to].x - gx, nodes[edge.to].z - gz) });
        }
      }
    }
    return [[sx, sz], [tx, tz]];
  }
}
