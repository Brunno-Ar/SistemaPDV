import { render, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { useSession } from "next-auth/react";
import { db } from "@/lib/local-db";
import { SyncManager } from "@/components/sync-manager";

jest.mock("@/lib/local-db", () => ({
  db: {
    open: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
    products: {
      clear: jest.fn().mockResolvedValue(0),
    },
    offlineSales: {
      clear: jest.fn().mockResolvedValue(0),
    },
    openTabs: {
      clear: jest.fn().mockResolvedValue(0),
    },
  },
}));

jest.mock("next-auth/react", () => ({
  useSession: jest.fn(),
}));

jest.mock("@/components/network-provider", () => ({
  useNetwork: () => ({ isOnline: false }),
}));

jest.mock("@/hooks/use-toast", () => ({
  toast: jest.fn(),
}));

describe("SyncManager", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useSession).mockReturnValue({
      data: null,
      status: "unauthenticated",
    } as any);
  });

  it("limpa apenas o cache de produtos ao deslogar e preserva contas e vendas offline", async () => {
    render(<SyncManager />);

    await waitFor(() => expect(db.products.clear).toHaveBeenCalledTimes(1));

    expect(db.open).toHaveBeenCalledTimes(1);
    expect(db.delete).not.toHaveBeenCalled();
    expect(db.openTabs.clear).not.toHaveBeenCalled();
    expect(db.offlineSales.clear).not.toHaveBeenCalled();
  });
});
