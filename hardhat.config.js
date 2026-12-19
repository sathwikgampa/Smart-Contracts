const path = require("path");
const { subtask } = require("hardhat/config");
const {
  TASK_COMPILE_SOLIDITY_GET_SOURCE_PATHS,
  TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD,
} = require("hardhat/builtin-tasks/task-names");

require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
require("@nomicfoundation/hardhat-network-helpers");

// Keep Agreement.sol at the project root instead of moving it to contracts/
subtask(TASK_COMPILE_SOLIDITY_GET_SOURCE_PATHS).setAction(async () => {
  return [path.join(__dirname, "Agreement.sol")];
});

// Use the local solc npm dependency so compilation works offline and matches compile.js
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args) => {
  if (args.solcVersion === "0.8.33") {
    return {
      compilerPath: require.resolve("solc/soljson.js"),
      isSolcJs: true,
      version: "0.8.33",
      longVersion: "0.8.33+commit.64118f21.Emscripten.clang",
    };
  }
  throw new Error(`Unsupported solc version requested: ${args.solcVersion}`);
});

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: "0.8.33",
  paths: {
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
};
