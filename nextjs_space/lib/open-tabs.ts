import { db, OpenTabItem, OpenTabLocal, ProductLocal } from "@/lib/local-db";

export type { OpenTabItem, OpenTabLocal } from "@/lib/local-db";

export interface CreateOpenTabInput {
  empresaId: string;
  userId: string;
  nome: string;
  observacao?: string;
  items?: OpenTabItem[];
}

export interface UpdateOpenTabMetaInput {
  nome?: string;
  observacao?: string;
}

export interface OpenTabActionResult {
  ok: boolean;
  tab?: OpenTabLocal;
  error?: string;
}

export interface DeleteOpenTabResult {
  ok: boolean;
  error?: string;
}

export interface OpenTabsSummary {
  count: number;
  totalAmount: number;
}

function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function generateTabId(): string {
  if (
    typeof globalThis !== "undefined" &&
    globalThis.crypto &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function ensureDbOpen(): Promise<void> {
  await db.open();
}

function normalizeId(value: string | undefined | null): string {
  return typeof value === "string" ? value.trim() : "";
}

function nextUpdatedAt(previousUpdatedAt: number): number {
  return Math.max(Date.now(), previousUpdatedAt + 1);
}

/**
 * Recalcula subtotal e desconto clampado de um item de conta em aberto,
 * preservando compatibilidade com CartItem de hooks/use-pos.ts.
 */
export function recalculateItem(item: OpenTabItem): OpenTabItem {
  const quantidade =
    Number.isFinite(item.quantidade) && item.quantidade > 0
      ? item.quantidade
      : 0;

  const fallbackPrice = Math.max(0, Number(item.product?.precoVenda) || 0);
  const precoUnitarioNoMomento =
    Number.isFinite(item.precoUnitarioNoMomento) &&
    item.precoUnitarioNoMomento >= 0
      ? item.precoUnitarioNoMomento
      : fallbackPrice;

  const bruto = roundCurrency(quantidade * precoUnitarioNoMomento);
  const rawDesconto = Number.isFinite(item.descontoAplicado)
    ? item.descontoAplicado
    : 0;
  const descontoAplicado = roundCurrency(
    Math.max(0, Math.min(rawDesconto, bruto)),
  );
  const subtotal = Math.max(0, roundCurrency(bruto - descontoAplicado));

  return {
    ...item,
    product: { ...item.product },
    quantidade,
    precoUnitarioNoMomento,
    descontoAplicado,
    subtotal,
  };
}

/**
 * Soma os subtotais recalculados de todos os itens da conta com arredondamento monetário.
 */
export function calculateTabTotal(items: OpenTabItem[]): number {
  if (!Array.isArray(items) || items.length === 0) return 0;
  const sum = items.reduce(
    (acc, item) => acc + recalculateItem(item).subtotal,
    0,
  );
  return roundCurrency(sum);
}

/**
 * Lista todas as contas em aberto estritamente filtradas por empresaId,
 * ordenadas da mais recentemente atualizada para a mais antiga.
 */
export async function listOpenTabs(empresaId: string): Promise<OpenTabLocal[]> {
  const cleanEmpresaId = normalizeId(empresaId);
  if (!cleanEmpresaId) return [];

  await ensureDbOpen();
  const tabs = await db.openTabs
    .where("empresaId")
    .equals(cleanEmpresaId)
    .toArray();

  return tabs.sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    return b.createdAt - a.createdAt;
  });
}

/**
 * Busca uma conta em aberto por ID garantindo isolamento multi-tenant (fail-closed).
 */
export async function getOpenTab(
  id: string,
  empresaId: string,
): Promise<OpenTabLocal | null> {
  const cleanId = normalizeId(id);
  const cleanEmpresaId = normalizeId(empresaId);
  if (!cleanId || !cleanEmpresaId) return null;

  await ensureDbOpen();
  const tab = await db.openTabs.get(cleanId);
  if (!tab || tab.empresaId !== cleanEmpresaId) {
    return null;
  }

  return tab;
}

async function withOwnedTab(
  tabId: string,
  empresaId: string,
  mutator: (
    tab: OpenTabLocal,
  ) =>
    | { ok: true; items?: OpenTabItem[]; nome?: string; observacao?: string }
    | { ok: false; error: string },
): Promise<OpenTabActionResult> {
  const tab = await getOpenTab(tabId, empresaId);
  if (!tab) {
    return { ok: false, error: "Conta em aberto não encontrada." };
  }

  const outcome = mutator(tab);
  if (!outcome.ok) {
    return outcome;
  }

  const nextItems = (outcome.items ?? tab.items).map(recalculateItem);
  const updatedTab: OpenTabLocal = {
    ...tab,
    nome: outcome.nome ?? tab.nome,
    observacao:
      "observacao" in outcome ? outcome.observacao : tab.observacao,
    items: nextItems,
    total: calculateTabTotal(nextItems),
    updatedAt: nextUpdatedAt(tab.updatedAt),
  };

  await db.openTabs.put(updatedTab);
  return { ok: true, tab: updatedTab };
}

/**
 * Cria e persiste uma nova conta em aberto no Dexie para a empresa/operador.
 */
export async function createOpenTab(
  input: CreateOpenTabInput,
): Promise<OpenTabActionResult> {
  const empresaId = normalizeId(input.empresaId);
  const userId = normalizeId(input.userId);
  const nome = normalizeId(input.nome);

  if (!empresaId) {
    return { ok: false, error: "Empresa não identificada." };
  }
  if (!userId) {
    return { ok: false, error: "Operador não identificado." };
  }
  if (!nome) {
    return { ok: false, error: "Informe um nome ou mesa para a conta." };
  }

  const normalizedItems = Array.isArray(input.items)
    ? input.items.filter((item) => item.quantidade > 0).map(recalculateItem)
    : [];

  const observacao = normalizeId(input.observacao) || undefined;
  const now = Date.now();

  const newTab: OpenTabLocal = {
    id: generateTabId(),
    empresaId,
    userId,
    nome,
    observacao,
    items: normalizedItems,
    total: calculateTabTotal(normalizedItems),
    createdAt: now,
    updatedAt: now,
  };

  await ensureDbOpen();
  await db.openTabs.put(newTab);

  return { ok: true, tab: newTab };
}

/**
 * Adiciona 1 unidade do produto à conta em aberto, validando estoque > 0 e limite máximo.
 */
export async function addProductToOpenTab(
  tabId: string,
  empresaId: string,
  product: ProductLocal,
): Promise<OpenTabActionResult> {
  if (!product || !normalizeId(product.id)) {
    return { ok: false, error: "Produto inválido." };
  }

  if (product.estoqueAtual <= 0) {
    return {
      ok: false,
      error: `O produto "${product.nome}" está sem estoque.`,
    };
  }

  return withOwnedTab(tabId, empresaId, (tab) => {
    const existingIndex = tab.items.findIndex(
      (item) => item.product.id === product.id,
    );

    if (existingIndex >= 0) {
      const currentItem = tab.items[existingIndex];
      if (currentItem.quantidade >= product.estoqueAtual) {
        return {
          ok: false,
          error:
            "Você já atingiu a quantidade máxima em estoque para este produto.",
        };
      }

      const nextItems = [...tab.items];
      nextItems[existingIndex] = recalculateItem({
        ...currentItem,
        product: { ...product },
        quantidade: currentItem.quantidade + 1,
      });
      return { ok: true, items: nextItems };
    }

    const newItem = recalculateItem({
      product: { ...product },
      quantidade: 1,
      descontoAplicado: 0,
      precoUnitarioNoMomento: product.precoVenda,
      subtotal: product.precoVenda,
    });

    return { ok: true, items: [...tab.items, newItem] };
  });
}

/**
 * Atualiza a quantidade de um item na conta em aberto; <= 0 remove o item e > estoqueAtual aplica teto.
 */
export async function updateOpenTabItemQuantity(
  tabId: string,
  empresaId: string,
  productId: string,
  quantidade: number,
): Promise<OpenTabActionResult> {
  const cleanProductId = normalizeId(productId);
  if (!cleanProductId) {
    return { ok: false, error: "Produto não informado." };
  }
  if (!Number.isFinite(quantidade)) {
    return { ok: false, error: "Quantidade inválida." };
  }

  return withOwnedTab(tabId, empresaId, (tab) => {
    if (quantidade <= 0) {
      return {
        ok: true,
        items: tab.items.filter((item) => item.product.id !== cleanProductId),
      };
    }

    const existingIndex = tab.items.findIndex(
      (item) => item.product.id === cleanProductId,
    );
    if (existingIndex < 0) {
      return { ok: false, error: "Item não encontrado na conta." };
    }

    const existingItem = tab.items[existingIndex];
    if (existingItem.product.estoqueAtual <= 0) {
      return {
        ok: false,
        error: `O produto "${existingItem.product.nome}" está sem estoque.`,
      };
    }

    const cappedQuantity = Math.min(
      quantidade,
      existingItem.product.estoqueAtual,
    );

    const nextItems = tab.items.map((item) =>
      item.product.id === cleanProductId
        ? recalculateItem({ ...item, quantidade: cappedQuantity })
        : item,
    );

    return { ok: true, items: nextItems };
  });
}

/**
 * Aplica desconto ao item, clampando entre 0 e (quantidade * precoUnitarioNoMomento).
 */
export async function updateOpenTabItemDiscount(
  tabId: string,
  empresaId: string,
  productId: string,
  desconto: number,
): Promise<OpenTabActionResult> {
  const cleanProductId = normalizeId(productId);
  if (!cleanProductId) {
    return { ok: false, error: "Produto não informado." };
  }
  if (!Number.isFinite(desconto)) {
    return { ok: false, error: "Desconto inválido." };
  }

  return withOwnedTab(tabId, empresaId, (tab) => {
    const exists = tab.items.some((item) => item.product.id === cleanProductId);
    if (!exists) {
      return { ok: false, error: "Item não encontrado na conta." };
    }

    const nextItems = tab.items.map((item) =>
      item.product.id === cleanProductId
        ? recalculateItem({ ...item, descontoAplicado: desconto })
        : item,
    );

    return { ok: true, items: nextItems };
  });
}

/**
 * Remove um item da conta em aberto e recalcula o total.
 */
export async function removeOpenTabItem(
  tabId: string,
  empresaId: string,
  productId: string,
): Promise<OpenTabActionResult> {
  const cleanProductId = normalizeId(productId);
  if (!cleanProductId) {
    return { ok: false, error: "Produto não informado." };
  }

  return withOwnedTab(tabId, empresaId, (tab) => ({
    ok: true,
    items: tab.items.filter((item) => item.product.id !== cleanProductId),
  }));
}

/**
 * Atualiza nome e/ou observação da conta em aberto.
 */
export async function updateOpenTabMeta(
  tabId: string,
  empresaId: string,
  meta: UpdateOpenTabMetaInput,
): Promise<OpenTabActionResult> {
  return withOwnedTab(tabId, empresaId, (tab) => {
    let nextNome = tab.nome;
    if (meta.nome !== undefined) {
      const trimmed = normalizeId(meta.nome);
      if (!trimmed) {
        return { ok: false, error: "Informe um nome válido para a conta." };
      }
      nextNome = trimmed;
    }

    const nextObservacao =
      meta.observacao !== undefined
        ? normalizeId(meta.observacao) || undefined
        : tab.observacao;

    return {
      ok: true,
      nome: nextNome,
      observacao: nextObservacao,
    };
  });
}

/**
 * Exclui uma conta em aberto validando o pertencimento à empresa (fail-closed).
 */
export async function deleteOpenTab(
  tabId: string,
  empresaId: string,
): Promise<DeleteOpenTabResult> {
  const tab = await getOpenTab(tabId, empresaId);
  if (!tab) {
    return { ok: false, error: "Conta em aberto não encontrada." };
  }

  await db.openTabs.delete(tab.id);
  return { ok: true };
}

/**
 * Retorna quantidade e valor total pendente das contas em aberto da empresa.
 */
export async function getOpenTabsSummary(
  empresaId: string,
): Promise<OpenTabsSummary> {
  const tabs = await listOpenTabs(empresaId);
  const totalAmount = roundCurrency(
    tabs.reduce((acc, tab) => acc + Number(tab.total || 0), 0),
  );

  return {
    count: tabs.length,
    totalAmount,
  };
}