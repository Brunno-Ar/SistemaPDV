import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { OpenTabLocal, ProductLocal } from "@/lib/local-db";

const cloneData = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const mockTabsStore = new Map<string, OpenTabLocal>();
const mockProductsStore = new Map<string, ProductLocal>();
const mockOfflineSales: Array<{ payload: unknown; timestamp: number }> = [];

jest.mock("@/lib/local-db", () => ({
  db: {
    open: jest.fn(async () => undefined),
    products: {
      limit: jest.fn(() => ({
        toArray: async () =>
          Array.from(mockProductsStore.values()).map((p) => cloneData(p)),
      })),
      filter: jest.fn((predicate: (p: ProductLocal) => boolean) => ({
        limit: () => ({
          toArray: async () =>
            Array.from(mockProductsStore.values())
              .filter(predicate)
              .map((p) => cloneData(p)),
        }),
      })),
      get: jest.fn(async (id: string) => {
        const p = mockProductsStore.get(id);
        return p ? cloneData(p) : undefined;
      }),
      update: jest.fn(async (id: string, patch: Partial<ProductLocal>) => {
        const existing = mockProductsStore.get(id);
        if (existing) {
          mockProductsStore.set(id, { ...existing, ...patch });
        }
      }),
    },
    offlineSales: {
      add: jest.fn(async (entry: { payload: unknown; timestamp: number }) => {
        mockOfflineSales.push(entry);
        return mockOfflineSales.length;
      }),
    },
    openTabs: {
      get: jest.fn(async (id: string) => {
        const found = mockTabsStore.get(id);
        return found ? cloneData(found) : undefined;
      }),
      put: jest.fn(async (tab: OpenTabLocal) => {
        mockTabsStore.set(tab.id, cloneData(tab));
        return tab.id;
      }),
      delete: jest.fn(async (id: string) => {
        mockTabsStore.delete(id);
      }),
      where: jest.fn((field: keyof OpenTabLocal) => ({
        equals: (value: string) => ({
          toArray: async () =>
            Array.from(mockTabsStore.values())
              .filter((tab) => tab[field] === value)
              .map((tab) => cloneData(tab)),
        }),
      })),
    },
  },
}));

jest.mock("next-auth/react", () => ({
  useSession: jest.fn(),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));

jest.mock("@/components/network-provider", () => ({
  useNetwork: () => ({ isOnline: true }),
}));

jest.mock("@/hooks/use-barcode-scanner", () => ({
  useBarcodeScanner: jest.fn(),
}));

jest.mock("@/app/(funcionario)/vender/_components/parts/SaleSuccessScreen", () => ({
  __esModule: true,
  default: ({
    total,
    onNewSale,
  }: {
    total: number;
    onNewSale: () => void;
  }) => (
    <div data-testid="sale-success-screen">
      <span>Venda concluída: R$ {total.toFixed(2)}</span>
      <button onClick={onNewSale}>Nova Venda</button>
    </div>
  ),
}));

import { useSession } from "next-auth/react";
import VenderClient from "@/app/(funcionario)/vender/_components/vender-client";
import { FechamentoCaixaDialog } from "@/app/(funcionario)/dashboard/_components/fechamento-caixa-dialog";
import { createOpenTab } from "@/lib/open-tabs";

const sampleProducts: ProductLocal[] = [
  {
    id: "prod-1",
    nome: "Água Mineral 500ml",
    sku: "AGUA-500",
    precoVenda: 5,
    estoqueAtual: 20,
    imagemUrl: null,
  },
  {
    id: "prod-2",
    nome: "Salgado Assado",
    sku: "SALG-01",
    precoVenda: 12.5,
    estoqueAtual: 10,
    imagemUrl: null,
  },
];

describe("VenderClient - Contas em Aberto e Alerta no Fechamento", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTabsStore.clear();
    mockProductsStore.clear();
    mockOfflineSales.length = 0;
    localStorage.clear();

    for (const product of sampleProducts) {
      mockProductsStore.set(product.id, cloneData(product));
    }

    jest.mocked(useSession).mockReturnValue({
      data: {
        user: {
          id: "user_1",
          name: "Operador",
          email: "op@test.com",
          role: "admin",
          empresaId: "emp_1",
        },
      },
      status: "authenticated",
    } as any);

    (global.fetch as jest.Mock) = jest.fn(async (url: string) => {
      if (url === "/api/sales") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: "sale_1" }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ caixaAberto: true }),
      };
    });
  });

  it("cria nova conta em aberto, adiciona itens com soma automática e fecha venda removendo comanda apenas após sucesso", async () => {
    render(<VenderClient />);

    await waitFor(() =>
      expect(screen.getByText("Água Mineral 500ml")).toBeInTheDocument(),
    );

    const tabsTrigger = screen.getByRole("tab", {
      name: /Contas em Aberto \(0\)/i,
    });
    fireEvent.mouseDown(tabsTrigger);
    fireEvent.click(tabsTrigger);

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Nova Conta em Aberto/i }),
      ).toBeInTheDocument(),
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Nova Conta em Aberto/i }),
    );

    fireEvent.change(screen.getByLabelText("Nome / Mesa"), {
      target: { value: "Mesa 01" },
    });
    fireEvent.change(screen.getByLabelText("Observação (opcional)"), {
      target: { value: "Sem gelo" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar Conta" }));

    await waitFor(() =>
      expect(screen.getByText("Conta em Aberto: Mesa 01")).toBeInTheDocument(),
    );

    // Adiciona 1 Água (R$ 5,00) e 1 Salgado (R$ 12,50) => Total R$ 17.50
    fireEvent.click(screen.getByText("Água Mineral 500ml"));
    await waitFor(() =>
      expect(screen.getAllByText(/R\$ 5\.00/).length).toBeGreaterThan(0),
    );

    fireEvent.click(screen.getByText("Salgado Assado"));
    await waitFor(() =>
      expect(screen.getAllByText(/R\$ 17\.50/).length).toBeGreaterThan(0),
    );
    const selectedTabSummary = screen
      .getAllByText(/2 itens/)
      .find((element) => element.textContent?.includes("R"));
    expect(selectedTabSummary).toHaveTextContent(/2 itens.*R\$ 17\.50/);
    expect(mockTabsStore.size).toBe(1);

    // Adiciona pagamento em Dinheiro no painel desktop (primeiro CartSummary visível)
    const dinheiroButtons = screen.getAllByRole("button", { name: /Dinheiro/i });
    fireEvent.click(dinheiroButtons[0]);
    const addPaymentBtn = screen.getByRole("button", { name: /Adicionar/i });
    fireEvent.click(addPaymentBtn);

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Fechar Conta/i }),
      ).toBeEnabled(),
    );

    fireEvent.click(screen.getByRole("button", { name: /Fechar Conta/i }));

    await waitFor(() =>
      expect(screen.getByTestId("sale-success-screen")).toBeInTheDocument(),
    );
    expect(screen.getByText("Venda concluída: R$ 17.50")).toBeInTheDocument();
    expect(mockTabsStore.size).toBe(0);
  });

  it("permite deixar venda rápida em aberto e limpar o carrinho rápido", async () => {
    render(<VenderClient />);

    await waitFor(() =>
      expect(screen.getByText("Água Mineral 500ml")).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText("Água Mineral 500ml"));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Deixar em Aberto/i }),
      ).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: /Deixar em Aberto/i }));
    fireEvent.change(screen.getByLabelText("Nome / Mesa"), {
      target: { value: "Balcão João" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar Conta" }));

    await waitFor(() =>
      expect(
        screen.getByText("Conta em Aberto: Balcão João"),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("tab", { name: /Contas em Aberto \(1\)/i }),
    ).toBeInTheDocument();

    // Volta para Venda Rápida e confirma que o carrinho rápido foi limpo
    const quickTrigger = screen.getByRole("tab", { name: /Venda Rápida/i });
    fireEvent.mouseDown(quickTrigger);
    fireEvent.click(quickTrigger);

    await waitFor(() =>
      expect(screen.getByText("Seu carrinho está vazio")).toBeInTheDocument(),
    );
  });

  it("exige confirmação ao excluir conta em aberto sem registrar venda", async () => {
    await createOpenTab({
      empresaId: "emp_1",
      userId: "user_1",
      nome: "Mesa 05",
      items: [
        {
          product: sampleProducts[0],
          quantidade: 2,
          descontoAplicado: 0,
          subtotal: 10,
          precoUnitarioNoMomento: 5,
        },
      ],
    });

    render(<VenderClient />);

    await waitFor(() =>
      expect(
        screen.getByRole("tab", { name: /Contas em Aberto \(1\)/i }),
      ).toBeInTheDocument(),
    );

    const tabsTrigger = screen.getByRole("tab", {
      name: /Contas em Aberto \(1\)/i,
    });
    fireEvent.mouseDown(tabsTrigger);
    fireEvent.click(tabsTrigger);

    await waitFor(() =>
      expect(screen.getByText("Mesa 05")).toBeInTheDocument(),
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Excluir conta Mesa 05/i }),
    );

    await waitFor(() =>
      expect(
        screen.getByText("Excluir conta em aberto?"),
      ).toBeInTheDocument(),
    );

    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Confirmar Exclusão/i }),
    );

    await waitFor(() =>
      expect(screen.queryByText("Mesa 05")).not.toBeInTheDocument(),
    );
    expect(mockTabsStore.size).toBe(0);
    expect(global.fetch).not.toHaveBeenCalledWith(
      "/api/sales",
      expect.anything(),
    );
  });

  it("mantém a conta em aberto se POST /api/sales falhar", async () => {
    (global.fetch as jest.Mock) = jest.fn(async (url: string) => {
      if (url === "/api/sales") {
        return {
          ok: false,
          status: 400,
          json: async () => ({ error: "Estoque insuficiente no servidor" }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ caixaAberto: true }),
      };
    });

    await createOpenTab({
      empresaId: "emp_1",
      userId: "user_1",
      nome: "Mesa 09",
      items: [
        {
          product: sampleProducts[0],
          quantidade: 1,
          descontoAplicado: 0,
          subtotal: 5,
          precoUnitarioNoMomento: 5,
        },
      ],
    });

    render(<VenderClient />);

    await waitFor(() =>
      expect(
        screen.getByRole("tab", { name: /Contas em Aberto \(1\)/i }),
      ).toBeInTheDocument(),
    );

    const tabsTrigger = screen.getByRole("tab", {
      name: /Contas em Aberto \(1\)/i,
    });
    fireEvent.mouseDown(tabsTrigger);
    fireEvent.click(tabsTrigger);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Abrir/i })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: /Abrir/i }));

    await waitFor(() =>
      expect(screen.getByText("Conta em Aberto: Mesa 09")).toBeInTheDocument(),
    );

    const dinheiroButtons = screen.getAllByRole("button", { name: /Dinheiro/i });
    fireEvent.click(dinheiroButtons[0]);
    fireEvent.click(screen.getByRole("button", { name: /Adicionar/i }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Fechar Conta/i }),
      ).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: /Fechar Conta/i }));

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith("/api/sales", expect.anything()),
    );
    expect(screen.queryByTestId("sale-success-screen")).not.toBeInTheDocument();
    expect(mockTabsStore.size).toBe(1);
  });

  it("exibe alerta no FechamentoCaixaDialog quando existem contas em aberto sem bloquear o fechamento", async () => {
    await createOpenTab({
      empresaId: "emp_1",
      userId: "user_1",
      nome: "Mesa 02",
      items: [
        {
          product: sampleProducts[1],
          quantidade: 2,
          descontoAplicado: 0,
          subtotal: 25,
          precoUnitarioNoMomento: 12.5,
        },
      ],
    });

    render(
      <FechamentoCaixaDialog
        open={true}
        onOpenChange={jest.fn()}
        onSuccess={jest.fn()}
        saldoInicial={100}
      />,
    );

    await waitFor(() =>
      expect(
        screen.getByText("1 conta em aberto pendente"),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText(/R\$\s*25,00/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Conferir Valores" }),
    ).toBeEnabled();
  });
});
