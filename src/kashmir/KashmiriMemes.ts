import type { KashGramMeme } from '../types/game';

export const LOADING_MEME_TIPS: string[] = [
  'Tata Sumo Capacity Math: 8 official seats = 14 passengers + 2 apple crates on the roof. "Agaa baih, jagah chhi!"',
  'PDD Electricity cuts have better timing than a 4★ SWAT ambush.',
  'Chillai Kalan Starter Pack: 1 Pheran + 1 Kangri + 4 Razais (+50 Armor).',
  'Calling Noon Chai "weird pink tea" triggers an instant 3★ Wanted Level in Srinagar.',
  'Beware of Relatives NPCs in Lal Chowk asking "Board result kya aaw?" — Sprint (Shift) to survive!',
  'Surviving the 6 AM Kandur Lavasa rush is harder than robbing the Lal Chowk Vault.',
  'No SWAT unit is scarier than a Kashmiri mom spotting muddy shoes on a clean carpet.',
];

export const BASE_MEMES: KashGramMeme[] = [
  {
    id: 'sumo_math',
    title: 'SRINAGAR SUMO PHYSICS',
    caption: 'Driver: "Agaa baih, jagah chhi!" Meanwhile 12 people and 3 sacks of walnuts are on the rear axle.',
    tag: '#JK01Life',
    accent: '#f5a623',
  },
  {
    id: 'pdd_cut',
    title: 'PDD CURTAILMENT TIMING',
    caption: 'Phone at 2%, Inverter beeping, 3★ Police chasing you — Peak Srinagar stealth buff unlocked.',
    tag: '#PDDBlackout',
    accent: '#38bdf8',
  },
  {
    id: 'chillai_kalan',
    title: 'CHILLAI KALAN STARTER PACK',
    caption: 'Pheran + Kangri + Samovar Noon Chai = Invincible until March.',
    tag: '#ChillaiKalan',
    accent: '#ec4899',
  },
  {
    id: 'relative_alert',
    title: 'LAL CHOWK BOSS FIGHT',
    caption: 'Uncle spotted near Ghanta Ghar: "Beta, Board result kya aaw?" — Press Shift immediately!',
    tag: '#RelativesAlert',
    accent: '#ef4444',
  },
];

export class KashmirMemesEngine {
  public feed: KashGramMeme[] = [...BASE_MEMES];

  public pushDynamicMeme(title: string, caption: string, tag: string, accent = '#4ade80') {
    this.feed.unshift({
      id: `dyn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      caption,
      tag,
      accent,
    });
    if (this.feed.length > 14) this.feed.pop();
  }
}
