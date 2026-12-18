// Kept in its own module so buddy.js doesn't bundle the whole data file.
export const BUDDY = {
  tickMs: 5 * 60e3,        // a visible page reports every 5 minutes that had input
  rewardEveryMin: 30,      // every 30 active minutes...
  coins: 5, xp: 50,        // ...earn this
  dailyCoinCap: 30,
};
