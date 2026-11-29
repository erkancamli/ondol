// Local fork of GIWA Sepolia for end to end tests. Blocks every second, like GIWA.
module.exports = {
  networks: {
    hardhat: {
      chainId: 91342,
      // Pinned to the saved snapshot's block so the site has nothing to catch up on and every
      // read comes from one cached block.
      forking: { url: process.env.FORK_URL || "https://sepolia-rpc.giwa.io", ...(process.env.FORK_BLOCK ? { blockNumber: Number(process.env.FORK_BLOCK) } : {}) },
      chains: { 91342: { hardforkHistory: { cancun: 0, prague: 1 } } },
      hardfork: "cancun",
      mining: { auto: true, interval: 1000 },
    },
  },
};
