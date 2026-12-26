declare module 'yuka' {
  export class Vector3 {
    x: number; y: number; z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    squaredLength(): number;
  }
  export class Path {
    loop: boolean;
    add(v: Vector3): this;
  }
  export class FollowPathBehavior {
    constructor(path?: Path, nextWaypointDistance?: number);
  }
  export class Vehicle {
    position: Vector3;
    velocity: Vector3;
    maxSpeed: number;
    steering: { add(b: unknown): void };
  }
  export class EntityManager {
    add(entity: unknown): void;
    update(delta: number): void;
  }
}
