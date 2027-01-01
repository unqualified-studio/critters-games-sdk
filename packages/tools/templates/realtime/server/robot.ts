import { defineRobot } from '@unqualified-studio/critters-sdk';
import type { Point, View } from '../shared/sim.ts';

export default defineRobot<View, Point>({
  steer({ bodies, star }, me, { memory, now, random }) {
    // Звезду замечает не сразу, иначе у человека не будет шансов.
    if (memory.star !== star.x) Object.assign(memory, { star: star.x, from: now + 500 + random() * 700 });
    return now < memory.from ? { ...bodies[me]! } : { x: star.x, y: star.y };
  },
});
