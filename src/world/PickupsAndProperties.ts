import * as THREE from 'three';
import type { WeaponId } from '../types/game';
import type { WorldBuilder } from './WorldBuilder';
import type { PlayerController } from '../player/PlayerController';
import type { AudioEngine } from '../audio/AudioEngine';

export interface StreetPickup {
  id: number;
  kind: 'cash' | 'health' | 'armor' | 'weapon';
  weaponId?: WeaponId;
  amount: number;
  x: number;
  z: number;
  respawnAt: number;
  mesh: THREE.Group;
}

export interface KashmirProperty {
  id: string;
  name: string;
  cost: number;
  income: number;
  x: number;
  z: number;
  owned: boolean;
  ring: THREE.Mesh;
}

export class PickupsAndProperties {
  public pickups: StreetPickup[] = [];
  public properties: KashmirProperty[] = [];
  private incomeTimer = 25;

  constructor(private scene: THREE.Scene, private world: WorldBuilder, ownedIds: string[]) {
    this.spawnPickups();
    this.spawnProperties(new Set(ownedIds));
  }

  private spawnPickups() {
    const specs: Omit<StreetPickup, 'id' | 'respawnAt' | 'mesh'>[] = [
      { kind: 'cash', amount: 2500, x: 18, z: 222 },
      { kind: 'health', amount: 40, x: 38, z: 235 },
      { kind: 'armor', amount: 50, x: -34, z: 248 },
      { kind: 'weapon', weaponId: 'smg', amount: 60, x: -135, z: 280 },
      { kind: 'weapon', weaponId: 'rifle', amount: 60, x: -245, z: 730 },
      { kind: 'weapon', weaponId: 'shotgun', amount: 24, x: 310, z: 225 },
      { kind: 'weapon', weaponId: 'sniper', amount: 15, x: 915, z: -120 },
      { kind: 'cash', amount: 5000, x: 1030, z: -175 },
      { kind: 'armor', amount: 50, x: 1680, z: -1605 },
      { kind: 'cash', amount: 4000, x: -460, z: 295 },
    ];

    const colMap: Record<string, number> = { cash: 0x4d9c68, health: 0xc24141, armor: 0x5b8db8, weapon: 0xe5a93c };
    specs.forEach((sp, id) => {
      const g = new THREE.Group();
      const y = this.world.sampleTerrainHeight(sp.x, sp.z);
      g.position.set(sp.x, y + 1.05, sp.z);
      const col = colMap[sp.kind];
      const core = new THREE.Mesh(
        sp.kind === 'weapon' ? new THREE.BoxGeometry(0.95, 0.34, 0.22) : new THREE.OctahedronGeometry(0.45, 0),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.5, roughness: 0.25 })
      );
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.55, 0.72, 16),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = -0.82;
      g.add(core, halo);
      this.scene.add(g);
      this.pickups.push({ ...sp, id, respawnAt: 0, mesh: g });
    });
  }

  private spawnProperties(ownedSet: Set<string>) {
    const defs = [
      { id: 'prop_teahouse', name: 'Lal Chowk Tea House', cost: 15000, income: 1200, x: -34, z: 215 },
      { id: 'prop_customs', name: 'Kashmir Customs Garage', cost: 30000, income: 2500, x: 310, z: 235 },
      { id: 'prop_houseboat', name: 'Dal Lake Houseboat Resort', cost: 55000, income: 4500, x: 1030, z: -195 },
      { id: 'prop_skilodge', name: 'Gulmarg Ski Lodge', cost: 80000, income: 6500, x: 1656, z: -1632 },
    ];
    for (const d of defs) {
      const owned = ownedSet.has(d.id);
      const col = owned ? 0x4d9c68 : 0xe5a93c;
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(1.5, 1.5, 1.2, 18, 1, true),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.34, side: THREE.DoubleSide })
      );
      ring.position.set(d.x, this.world.sampleTerrainHeight(d.x, d.z) + 0.6, d.z);
      this.scene.add(ring);
      this.properties.push({ ...d, owned, ring });
    }
  }

  public nearestBuyable(x: number, z: number): KashmirProperty | null {
    for (const p of this.properties) {
      if (Math.hypot(p.x - x, p.z - z) < 7.5) return p;
    }
    return null;
  }

  public tryBuyNearest(player: PlayerController, cash: number, onSpend: (cost: number, propId: string) => void): string | null {
    const p = this.nearestBuyable(player.pos.x, player.pos.z);
    if (!p) return null;
    if (p.owned) {
      if (p.id === 'prop_customs' && player.activeVehicle) {
        player.activeVehicle.hp = 100;
        return `Kashmir Customs: Repaired ${player.activeVehicle.name}!`;
      }
      return `${p.name} owned (+₹${p.income.toLocaleString()}/cycle)`;
    }
    if (cash < p.cost) return `Need ₹${p.cost.toLocaleString()} to buy ${p.name}!`;
    p.owned = true;
    (p.ring.material as THREE.MeshBasicMaterial).color.setHex(0x4d9c68);
    onSpend(p.cost, p.id);
    return `PROPERTY ACQUIRED: ${p.name} (+₹${p.income.toLocaleString()} income)!`;
  }

  public update(
    dt: number,
    elapsed: number,
    player: PlayerController,
    audio: AudioEngine,
    onCash: (amt: number, msg?: string) => void
  ): KashmirProperty | null {
    for (const pk of this.pickups) {
      if (pk.respawnAt > 0) {
        if (elapsed >= pk.respawnAt) { pk.respawnAt = 0; pk.mesh.visible = true; }
        continue;
      }
      pk.mesh.children[0].rotation.y = elapsed * 2.4;
      pk.mesh.children[0].position.y = Math.sin(elapsed * 3.2 + pk.id) * 0.14;
      if (Math.hypot(player.pos.x - pk.x, player.pos.z - pk.z) < 3.2) {
        pk.respawnAt = elapsed + 22;
        pk.mesh.visible = false;
        audio.playChime();
        if (pk.kind === 'cash') onCash(pk.amount, `+₹${pk.amount.toLocaleString()} Street Stash!`);
        else if (pk.kind === 'health') player.hp = Math.min(100, player.hp + pk.amount);
        else if (pk.kind === 'armor') player.armor = Math.min(100, player.armor + pk.amount);
        else if (pk.kind === 'weapon' && pk.weaponId) {
          player.weapon = pk.weaponId;
          player.reserveAmmo[pk.weaponId] += pk.amount;
          onCash(0, `Picked up ${pk.weaponId.toUpperCase()} (+${pk.amount} ammo)`);
        }
      }
    }

    this.incomeTimer -= dt;
    if (this.incomeTimer <= 0) {
      this.incomeTimer = 25;
      const total = this.properties.filter(p => p.owned).reduce((s, p) => s + p.income, 0);
      if (total > 0) onCash(total, `Empire Revenue Collected: +₹${total.toLocaleString()}`);
    }

    for (const prop of this.properties) prop.ring.rotation.y = elapsed * 1.4;
    return this.nearestBuyable(player.pos.x, player.pos.z);
  }
}
