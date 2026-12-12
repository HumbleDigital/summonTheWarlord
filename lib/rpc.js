import { address, createSolanaRpc } from "@solana/kit";

export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const TOKEN_PROGRAMS = new Set([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]);
const COMMITMENT = "confirmed";

// Read-only RPC: balances, mint decimals, health. Swaps never go through here.
const rpcClients = new Map();

function getRpc(rpcUrl) {
  if (!rpcClients.has(rpcUrl)) {
    rpcClients.set(rpcUrl, createSolanaRpc(rpcUrl));
  }
  return rpcClients.get(rpcUrl);
}

/** @returns {Promise<bigint>} */
export async function getSolBalanceLamports(rpcUrl, ownerAddress) {
  const { value } = await getRpc(rpcUrl)
    .getBalance(address(ownerAddress), { commitment: COMMITMENT })
    .send();
  return BigInt(value);
}

/** Decimals of an SPL Token or Token-2022 mint. */
export async function getMintDecimals(rpcUrl, mintAddress) {
  const { value } = await getRpc(rpcUrl)
    .getAccountInfo(address(mintAddress), { commitment: COMMITMENT, encoding: "jsonParsed" })
    .send();
  const decimals = value?.data?.parsed?.info?.decimals;
  if (!value || !TOKEN_PROGRAMS.has(value.owner) || !Number.isInteger(decimals)) {
    throw new Error(`Mint ${mintAddress} is not an SPL Token or Token-2022 mint.`);
  }
  return decimals;
}

/**
 * Total balance of `mintAddress` across the owner's token accounts. The mint
 * filter makes the RPC node pick the mint's program, so one call covers both
 * SPL Token and Token-2022 accounts.
 * @returns {Promise<{ amount: bigint, decimals: number, programId: string | null }>}
 */
export async function getTokenBalanceInfo(rpcUrl, ownerAddress, mintAddress) {
  const { value: accounts } = await getRpc(rpcUrl)
    .getTokenAccountsByOwner(
      address(ownerAddress),
      { mint: address(mintAddress) },
      { commitment: COMMITMENT, encoding: "jsonParsed" }
    )
    .send();

  let amount = 0n;
  let decimals = null;
  let programId = null;
  for (const { account } of accounts) {
    if (!TOKEN_PROGRAMS.has(account.owner)) continue;
    const tokenAmount = account.data?.parsed?.info?.tokenAmount;
    if (!tokenAmount) continue;
    amount += BigInt(tokenAmount.amount);
    decimals = tokenAmount.decimals;
    programId = account.owner;
  }
  if (decimals === null) {
    decimals = await getMintDecimals(rpcUrl, mintAddress);
  }
  return { amount, decimals, programId };
}

/** Resolves when the RPC reports "ok"; throws otherwise. */
export async function checkRpcHealth(rpcUrl) {
  const result = await getRpc(rpcUrl).getHealth().send();
  if (result !== "ok") {
    throw new Error(`RPC returned unhealthy status: ${JSON.stringify(result)}`);
  }
  return result;
}
