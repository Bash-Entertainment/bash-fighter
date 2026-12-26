// Hand-written lines for the guide page, keyed by the same ids the game uses.
// Numbers belong in guide-page.ts, which reads them from the game data.
export const FIGHTER_ADVICE: Record<string, string> = {
  placeholder: 'The default pick. Nothing is extreme, so what you learn here works with every other fighter.',
  ballast: 'Slow to start and hard to throw around. Let others miss, then answer with Wrecking Swing.',
  voltling: 'Quick on the ground and in the air, and pays for it by flying far when hit.',
  reed: 'Attacks reach much further than anyone expects. Keep people at the end of your range.',
  wisp: 'Light, fast and weak. Hit often and leave before the answer comes.',
  zephyr: 'The quickest air attacks in the game. Jump first, then fight.',
  anchor: 'The heaviest fighter with the biggest hits. Every attack is slow, so pick the moment.',
  scrapper: 'The fastest jab in the game. Get close and stay close.',
};

export const STAGE_NOTES: Record<string, string> = {
  'battle-royale-20': 'Wide, with loose platforms at different heights. Plenty of room to get away and plenty of places to land.',
  'the-undercroft': 'Two long floors with a hole between them and one bridge above. A hit toward the middle can be a knockout.',
  'the-spire': 'Narrow and tall, with walls beside the upper platforms. There is nowhere to run, so the fight moves up.',
  'the-foundry': 'Two walls cut the floor into three rooms. The only way across is over the top.',
  'the-atoll': 'Three islands and two bridges. No walls to stop you, and nothing below you between the islands.',
  'the-quarry': 'One unbroken floor with a stepped pyramid on it. Drop through any step when the top gets crowded.',
  'the-rooftops': 'Separate roofs at night. Watch your feet: every gap between buildings is a fall.',
};
