import { NextResponse } from "next/server";

export const runtime = "edge";

export async function GET(
  _request: Request,
  context: { params: Promise<{ walletAddress: string }> }
) {
  const { walletAddress } = await context.params;

  if (!walletAddress) {
    return NextResponse.json(
      { error: "Missing walletAddress" },
      { status: 400 }
    );
  }

  const apiUrl = `https://api.collectorcrypt.com/cards/${encodeURIComponent(
    walletAddress
  )}?page=1&step=100&cardType=Card`;

  const upstream = await fetch(apiUrl, {
    headers: {
      accept: "application/json",
    },
    // Avoid stale data when iterating during dev
    cache: "no-store",
  });

  if (!upstream.ok) {
    return NextResponse.json(
      {
        error: "Upstream request failed",
        status: upstream.status,
      },
      { status: 502 }
    );
  }

  const data = await upstream.json();
  return NextResponse.json(data);
}
