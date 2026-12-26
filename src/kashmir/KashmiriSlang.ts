export interface SlangLine {
  kashmiri: string;
  english: string;
  category: 'chill' | 'traffic' | 'police' | 'winter' | 'relative';
}

export const KASHMIRI_SLANG: SlangLine[] = [
  { kashmiri: 'As-salamu alaykum Jigar!', english: 'Peace be upon you, close friend!', category: 'chill' },
  { kashmiri: 'Kya chhu haal baya?', english: 'How are you doing, brother?', category: 'chill' },
  { kashmiri: 'Walah, gaddi chha zabardast!', english: 'Whoa, that car is awesome!', category: 'chill' },
  { kashmiri: 'Paze baya?', english: 'Seriously, bro?', category: 'chill' },
  { kashmiri: 'Subah bakhair Lala!', english: 'Good morning, friend!', category: 'chill' },

  { kashmiri: 'Hata wuchh pakaan!', english: 'Hey! Watch where you are going!', category: 'traffic' },
  { kashmiri: 'Hata myaani, brake lagav!', english: 'Hey buddy, hit the brakes!', category: 'traffic' },
  { kashmiri: 'Agaa baih, jagah chhi!', english: 'Move forward inside, there is plenty of space!', category: 'traffic' },
  { kashmiri: 'Side de baya, Sumo aa rahi hai!', english: 'Give way bro, the Tata Sumo is coming!', category: 'traffic' },
  { kashmiri: 'Gaddiye manz bah jaldi!', english: 'Get in the car fast!', category: 'traffic' },

  { kashmiri: 'J&K Police! Gaddi side kar baya!', english: 'J&K Police! Pull the vehicle over!', category: 'police' },
  { kashmiri: 'Naka laga hai aage, kahan bhagega!', english: 'Checkpoint ahead, nowhere to run!', category: 'police' },
  { kashmiri: 'Hata rukh ja, license dikha!', english: 'Hey stop right there, show your license!', category: 'police' },

  { kashmiri: 'Kanger lagai, Chillai Kalan chhu!', english: 'Hold the Kangri close, harsh winter is here!', category: 'winter' },
  { kashmiri: 'Kandur peth garam Lavasa laana hai!', english: 'Got to bring hot Lavasa bread from the bakery!', category: 'winter' },
  { kashmiri: 'Ek cup Noon Chai pila de Jigar!', english: 'Serve me a steaming cup of Noon Chai, friend!', category: 'winter' },
  { kashmiri: 'Hata ball gayi!', english: 'Hey, the cricket ball is gone!', category: 'traffic' },

  { kashmiri: 'Beta, Board result kya aaw?', english: 'Son, what happened to your Board exam result?', category: 'relative' },
  { kashmiri: 'Shaadi kab karoge beta?', english: 'When are you getting married, son?', category: 'relative' },
];

export function pickSlang(category: SlangLine['category']): SlangLine {
  const list = KASHMIRI_SLANG.filter(s => s.category === category);
  return list[Math.floor(Math.random() * list.length)] || KASHMIRI_SLANG[0];
}

export function formatSlang(line: SlangLine, showEnglish: boolean): string {
  return showEnglish ? `${line.kashmiri} (${line.english})` : line.kashmiri;
}
