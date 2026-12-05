/**
 * @jest-environment node
 *
 * Testes para a camada offline-first de contas em aberto (lib/open-tabs.ts):
 * - Criação, validação de campos obrigatórios e snapshot de itens
 * - Adição de produtos, soma automática, desconto com clamp e remoção por quantidade <= 0
 * - Validação de estoque (estoqueAtual <= 0 e limite máximo de estoque)
 * - Isolamento multi-tenant estrito por empresaId (fail-closed)
 * - Resumo getOpenTabsSummary (count + totalAmount) para fechamento de caixa
 */

import type { OpenTabLocal, ProductLocal } from "@/lib/local-db";

const mockTabsStore = new Map<string, OpenTabLocal>();

jest.mock("@/lib/local-db", () => ({
  db: {
    open: jest.fn(async () => undefined),
    openTabs: {
      get: jest.fn(async (id: string) => {
        const found = mockTabsStore.get(id);
        return found ? structuredClone(found) : undefined;
      }),
      put: jest.fn(async (tab: OpenTabLocal) => {
        mockTabsStore.set(tab.id, structuredClone(tab));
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
              .map((tab) => structuredClone(tab)),
        }),
      })),
    },
  },
}));

import {
  addProductToOpenTab,
  calculateTabTotal,
  createOpenTab,
  deleteOpenTab,
  getOpenTab,
  getOpenTabsSummary,
  listOpenTabs,
  recalculateItem,
  removeOpenTabItem,
  updateOpenTabItemDiscount,
  updateOpenTabItemQuantity,
  updateOpenTabMeta,
} from "@/lib/open-tabs";

const cerveja: ProductLocal = {
  id: "prod-1",
  nome: "Cerveja IPA 600ml",
  sku: "7890001",
  precoVenda: 18.5,
  estoqueAtual: 3,
  imagemUrl: null,
};

const porcao: ProductLocal = {
  id: "prod-2",
  nome: "Porção de Batata",
  sku: "7890002",
  precoVenda: 32,
  estoqueAtual: 10,
  imagemUrl: null,
};

const semEstoque: ProductLocal = {
  id: "prod-3",
  nome: "Vinho Esgotado",
  sku: "7890003",
  precoVenda: 90,
  estoqueAtual: 0,
  imagemUrl: null,
};

describe("lib/open-tabs", () => {
  beforeEach(() => {
    mockTabsStore.clear();
    jest.clearAllMocks();
  });

  describe("funções puras de cálculo", () => {
    it("recalcula subtotal clampando desconto negativo ou acima do bruto", () => {
      const itemNegativo = recalculateItem({
        product: cerveja,
        quantidade: 2,
        precoUnitarioNoMomento: 18.5,
        descontoAplicado: -10,
        subtotal: 0,
      });
      expect(itemNegativo.descontoAplicado).toBe(0);
      expect(itemNegativo.subtotal).toBe(37);

      const itemExcedente = recalculateItem({
        product: cerveja,
        quantidade: 2,
        precoUnitarioNoMomento: 18.5,
        descontoAplicado: 999,
        subtotal: 0,
      });
      expect(itemExcedente.descontoAplicado).toBe(37);
      expect(itemExcedente.subtotal).toBe(0);
    });

    it("calcula total da conta somando subtotais com precisão monetária", () => {
      const total = calculateTabTotal([
        {
          product: cerveja,
          quantidade: 2,
          precoUnitarioNoMomento: 18.5,
          descontoAplicado: 2.05,
          subtotal: 34.95,
        },
        {
          product: porcao,
          quantidade: 1,
          precoUnitarioNoMomento: 32,
          descontoAplicado: 0,
          subtotal: 32,
        },
      ]);

      expect(total).toBe(66.95);
      expect(calculateTabTotal([])).toBe(0);
    });
  });

  describe("criação e listagem", () => {
    it("exige nome, empresaId e userId válidos para criar conta", async () => {
      const semNome = await createOpenTab({
        empresaId: "emp-1",
        userId: "user-1",
        nome: "   ",
      });
      expect(semNome.ok).toBe(false);

      const semEmpresa = await createOpenTab({
        empresaId: "",
        userId: "user-1",
        nome: "Mesa 01",
      });
      expect(semEmpresa.ok).toBe(false);

      const semUsuario = await createOpenTab({
        empresaId: "emp-1",
        userId: " ",
        nome: "Mesa 01",
      });
      expect(semUsuario.ok).toBe(false);
    });

    it("cria conta com trim, calcula total dos itens iniciais e lista ordenada por updatedAt desc", async () => {
      const created1 = await createOpenTab({
        empresaId: "emp-1",
        userId: "user-1",
        nome: "  Mesa 01  ",
        observacao: "  Perto do balcão ",
        items: [
          {
            product: cerveja,
            quantidade: 2,
            precoUnitarioNoMomento: 18.5,
            descontoAplicado: 2,
            subtotal: 35,
          },
        ],
      });
      expect(created1.ok).toBe(true);
      expect(created1.tab?.nome).toBe("Mesa 01");
      expect(created1.tab?.observacao).toBe("Perto do balcão");
      expect(created1.tab?.total).toBe(35);

      await new Promise((r) => setTimeout(r, 5));

      const created2 = await createOpenTab({
        empresaId: "emp-1",
        userId: "user-1",
        nome: "Mesa 02",
      });
      expect(created2.ok).toBe(true);

      const lista = await listOpenTabs("emp-1");
      expect(lista.map((t) => t.nome)).toEqual(["Mesa 02", "Mesa 01"]);
    });
  });

  describe("itens, estoque e descontos", () => {
    it("adiciona produtos, soma automaticamente e respeita limite de estoque", async () => {
      const created = await createOpenTab({
        empresaId: "emp-1",
        userId: "user-1",
        nome: "Comanda João",
      });
      const tabId = created.tab!.id;

      // Produto sem estoque é rejeitado
      const resEsgotado = await addProductToOpenTab(tabId, "emp-1", semEstoque);
      expect(resEsgotado.ok).toBe(false);
      expect(resEsgotado.error).toMatch(/sem estoque/i);

      // Adiciona até o limite (estoqueAtual = 3)
      for (let i = 1; i <= 3; i++) {
        const res = await addProductToOpenTab(tabId, "emp-1", cerveja);
        expect(res.ok).toBe(true);
        expect(res.tab?.items[0].quantidade).toBe(i);
        expect(res.tab?.total).toBe(i * 18.5);
      }

      // 4a tentativa bloqueada pelo limite de estoque
      const resLimite = await addProductToOpenTab(tabId, "emp-1", cerveja);
      expect(resLimite.ok).toBe(false);
      expect(resLimite.error).toMatch(/estoque/i);

      // Adiciona segundo produto
      const resPorcao = await addProductToOpenTab(tabId, "emp-1", porcao);
      expect(resPorcao.ok).toBe(true);
      expect(resPorcao.tab?.items).toHaveLength(2);
      expect(resPorcao.tab?.total).toBe(3 * 18.5 + 32);
    });

    it("atualiza quantidade com teto de estoque e remove item quando quantidade <= 0", async () => {
      const created = await createOpenTab({
        empresaId: "emp-1",
        userId: "user-1",
        nome: "Mesa 04",
      });
      const tabId = created.tab!.id;

      await addProductToOpenTab(tabId, "emp-1", cerveja);
      await addProductToOpenTab(tabId, "emp-1", porcao);

      // Tenta colocar 99 unidades onde estoque é 3 -> limita a 3
      const resTeto = await updateOpenTabItemQuantity(
        tabId,
        "emp-1",
        cerveja.id,
        99,
      );
      expect(resTeto.ok).toBe(true);
      const itemCerveja = resTeto.tab?.items.find(
        (i) => i.product.id === cerveja.id,
      );
      expect(itemCerveja?.quantidade).toBe(3);

      // Quantidade 0 remove o item
      const resRemove = await updateOpenTabItemQuantity(
        tabId,
        "emp-1",
        cerveja.id,
        0,
      );
      expect(resRemove.ok).toBe(true);
      expect(resRemove.tab?.items).toHaveLength(1);
      expect(resRemove.tab?.items[0].product.id).toBe(porcao.id);
      expect(resRemove.tab?.total).toBe(32);
    });

    it("aplica desconto clampado entre 0 e o valor bruto do item e permite remover item", async () => {
      const created = await createOpenTab({
        empresaId: "emp-1",
        userId: "user-1",
        nome: "Mesa 05",
      });
      const tabId = created.tab!.id;
      await addProductToOpenTab(tabId, "emp-1", porcao); // 32.00

      const resDesc = await updateOpenTabItemDiscount(
        tabId,
        "emp-1",
        porcao.id,
        5.5,
      );
      expect(resDesc.ok).toBe(true);
      expect(resDesc.tab?.items[0].descontoAplicado).toBe(5.5);
      expect(resDesc.tab?.items[0].subtotal).toBe(26.5);
      expect(resDesc.tab?.total).toBe(26.5);

      const resClamp = await updateOpenTabItemDiscount(
        tabId,
        "emp-1",
        porcao.id,
        200,
      );
      expect(resClamp.ok).toBe(true);
      expect(resClamp.tab?.items[0].descontoAplicado).toBe(32);
      expect(resClamp.tab?.total).toBe(0);

      const resRem = await removeOpenTabItem(tabId, "emp-1", porcao.id);
      expect(resRem.ok).toBe(true);
      expect(resRem.tab?.items).toHaveLength(0);
      expect(resRem.tab?.total).toBe(0);
    });

    it("atualiza metadados e valida nome não vazio", async () => {
      const created = await createOpenTab({
        empresaId: "emp-1",
        userId: "user-1",
        nome: "Mesa 07",
      });
      const tabId = created.tab!.id;

      const invalido = await updateOpenTabMeta(tabId, "emp-1", { nome: "   " });
      expect(invalido.ok).toBe(false);

      const valido = await updateOpenTabMeta(tabId, "emp-1", {
        nome: "Mesa 07 VIP",
        observacao: "Cliente pediu conta dividida",
      });
      expect(valido.ok).toBe(true);
      expect(valido.tab?.nome).toBe("Mesa 07 VIP");
      expect(valido.tab?.observacao).toBe("Cliente pediu conta dividida");
    });
  });

  describe("isolamento multi-tenant e resumo de fechamento", () => {
    it("bloqueia leitura, mutação e exclusão quando empresaId não corresponde (fail-closed)", async () => {
      const empA = await createOpenTab({
        empresaId: "empresa-A",
        userId: "user-a",
        nome: "Mesa A1",
      });
      const tabId = empA.tab!.id;

      expect(await getOpenTab(tabId, "empresa-B")).toBeNull();
      expect(await listOpenTabs("empresa-B")).toEqual([]);

      const addCross = await addProductToOpenTab(tabId, "empresa-B", cerveja);
      expect(addCross.ok).toBe(false);

      const qtyCross = await updateOpenTabItemQuantity(
        tabId,
        "empresa-B",
        cerveja.id,
        1,
      );
      expect(qtyCross.ok).toBe(false);

      const discCross = await updateOpenTabItemDiscount(
        tabId,
        "empresa-B",
        cerveja.id,
        1,
      );
      expect(discCross.ok).toBe(false);

      const metaCross = await updateOpenTabMeta(tabId, "empresa-B", {
        nome: "Hack",
      });
      expect(metaCross.ok).toBe(false);

      const delCross = await deleteOpenTab(tabId, "empresa-B");
      expect(delCross.ok).toBe(false);

      // Comanda original segue intacta na empresa-A
      const intacta = await getOpenTab(tabId, "empresa-A");
      expect(intacta?.nome).toBe("Mesa A1");
    });

    it("calcula getOpenTabsSummary isolado por empresaId", async () => {
      const t1 = await createOpenTab({
        empresaId: "empresa-A",
        userId: "u1",
        nome: "Mesa 1",
      });
      await addProductToOpenTab(t1.tab!.id, "empresa-A", cerveja); // 18.50

      const t2 = await createOpenTab({
        empresaId: "empresa-A",
        userId: "u1",
        nome: "Mesa 2",
      });
      await addProductToOpenTab(t2.tab!.id, "empresa-A", porcao); // 32.00

      const tB = await createOpenTab({
        empresaId: "empresa-B",
        userId: "u2",
        nome: "Mesa B",
      });
      await addProductToOpenTab(tB.tab!.id, "empresa-B", porcao); // 32.00

      expect(await getOpenTabsSummary("empresa-A")).toEqual({
        count: 2,
        totalAmount: 50.5,
      });
      expect(await getOpenTabsSummary("empresa-B")).toEqual({
        count: 1,
        totalAmount: 32,
      });

      const del = await deleteOpenTab(t1.tab!.id, "empresa-A");
      expect(del.ok).toBe(true);
      expect(await getOpenTabsSummary("empresa-A")).toEqual({
        count: 1,
        totalAmount: 32,
      });
    });
  });
});