// Player avatars: the first 50 emotes on betterttv.com/emotes/trending (December 2026).
// An avatar is stored and sent as the emote's 24-hex id; the image is loaded from BTTV's CDN.
export const EMOTES: { code: string; id: string }[] = [
  ["catJAM", "5f1b0186cf6d2144653d2970"], ["lookUp", "6300211aecbd4181542464cb"], ["Cinema", "653f1bac7080a9fc246a0b81"],
  ["KEKW", "5e9c6c187e090362f8b0b9e8"], ["NOOO", "5fd1610acbd462462d56cd7d"], ["popCat", "5fa8f232eca18f6455c2b2e1"],
  ["hiii", "65c22781eb58e412d8b43357"], ["catKISS", "5f455410b2efd65d77e8cb14"], ["yesyes", "608c226c39b5010444d09256"],
  ["DonoWall", "5efcd82551e3910deed68751"], ["GIGACHAD", "609431bc39b5010444d0cbdc"], ["sniffa", "60be7fa7f8b3f62601c3a4b2"],
  ["Clap", "55b6f480e66682f576dd94f5"], ["modCheck", "5d7eefb7c0652668c9e4d394"], ["HUHH", "6220c51b06fd6a9f5be613b4"],
  ["Sadge", "5e0fa9d40550d42106b8a489"], ["ratJAM", "5f43037db2efd65d77e8a88f"], ["SadCat", "5b96e7f1bbf4663f648795b1"],
  ["HUHH", "61cf4c6ec8cc7f36d52b27a9"], ["BongoTap", "5ba6d5ba6ee0c23989d52b10"], ["EZ", "5590b223b344e2c42a9e28e3"],
  ["OMEGALUL", "583089f4737a8e61abb0186b"], ["peepoLeave", "5d324913ff6ed36801311fd2"], ["NODDERS", "5eadf40074046462f7687d0f"],
  ["peepoClap", "5d38aaa592fc550c2d5996b8"], ["vibe", "6228bfe606fd6a9f5be69c39"], ["POGGERS", "58ae8407ff7b7276f8e594f2"],
  ["NOPERS", "5ec39a9db289582eef76f733"], ["peepoShy", "5eaa12a074046462f768344b"], ["blobDance", "5ada077451d4120ea3918426"],
  ["BOOBA", "5fa99424eca18f6455c2bca5"], ["Pog", "5ff827395ef7d10c7912c106"], ["PepeHands", "59f27b3f4ebd8047f54dee29"],
  ["peepoArrive", "5d922afbc0652668c9e52ead"], ["dance", "5aa1d0e311237146531078b0"], ["pepeJAM", "5b77ac3af7bddc567b1d5fb2"],
  ["monkaW", "59ca6551b27c823d5b1fd872"], ["pepeD", "5b1740221c5a6065a7bad4b5"], ["peepoHey", "5c0e1a3c6c146e7be4ff5c0c"],
  ["PepegaAim", "5d0d7140ca4f4b50240ff6b4"], ["monkaHmm", "5aa16eb65d4a424654d7e3e5"], ["RainbowPls", "5b35cae2f3a33e2b6f0058ef"],
  ["PepeLaugh", "5c548025009a2e73916b3a37"], ["5Head", "5d6096974932b21d9c332904"], ["Pepega", "5aca62163e290877a25481ad"],
  ["PepePls", "55898e122612142e6aaa935b"], ["PepeLaugh", "59b73909b27c823d5b1f6052"], ["AYAYA", "58493695987aab42df852e0f"],
  ["pepoDance", "5a6edb51f730010d194bdd46"], ["DoNotPutMeInTheCrystal", "6b1cdfa63b27aca28dcb1c9d"],
].map(([code, id]) => ({ code, id }));

export const isEmoteId = (a: unknown): a is string => typeof a === "string" && /^[0-9a-f]{24}$/.test(a);
export const emoteUrl = (id: string) => `https://cdn.betterttv.net/emote/${id}/3x.webp`;
