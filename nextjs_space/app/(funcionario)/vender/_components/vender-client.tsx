"use client";

import { PageHeader } from "@/components/ui/page-header";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  ClassicLoader,
  AnimatedLoadingSkeleton,
} from "@/components/ui/loading";
import { Product, usePOS } from "@/hooks/use-pos";
import { useRouter } from "next/navigation";
import {
  ProductGrid,
  CartSummary,
  SaleSuccessScreen,
  ClosedRegisterAlert,
  OpenTabsPanel,
} from "./parts";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ShoppingCart, FolderOpen } from "lucide-react";

import { useSession } from "next-auth/react";
import { useBarcodeScanner } from "@/hooks/use-barcode-scanner";
import { toast } from "@/hooks/use-toast";
import {
  OpenTabLocal,
  addProductToOpenTab,
  createOpenTab,
  deleteOpenTab,
  listOpenTabs,
  removeOpenTabItem,
  updateOpenTabItemDiscount,
  updateOpenTabItemQuantity,
  updateOpenTabMeta,
} from "@/lib/open-tabs";

export default function VenderClient() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const [caixaFechado, setCaixaFechado] = useState(false);
  const [verificandoCaixa, setVerificandoCaixa] = useState(true);

  const empresaId = session?.user?.empresaId ?? "";
  const userId = session?.user?.id ?? "";

  const [activeMode, setActiveMode] = useState<"quick" | "tabs">("quick");
  const [openTabs, setOpenTabs] = useState<OpenTabLocal[]>([]);
  const [loadingTabs, setLoadingTabs] = useState(false);
  const [selectedTabId, setSelectedTabId] = useState<string | null>(null);

  // Modais de criação/edição de conta em aberto
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createSource, setCreateSource] = useState<"new" | "from_cart">("new");
  const [tabNameInput, setTabNameInput] = useState("");
  const [tabObsInput, setTabObsInput] = useState("");
  const [tabFormError, setTabFormError] = useState<string | null>(null);
  const [savingTabModal, setSavingTabModal] = useState(false);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);

  const refreshOpenTabs = useCallback(async () => {
    if (!empresaId) {
      setOpenTabs([]);
      return;
    }
    setLoadingTabs(true);
    try {
      const tabs = await listOpenTabs(empresaId);
      setOpenTabs(tabs);
    } catch (error) {
      console.error("Erro ao carregar contas em aberto:", error);
    } finally {
      setLoadingTabs(false);
    }
  }, [empresaId]);

  useEffect(() => {
    refreshOpenTabs();
  }, [refreshOpenTabs]);

  const selectedTab = useMemo(
    () => openTabs.find((tab) => tab.id === selectedTabId) ?? null,
    [openTabs, selectedTabId],
  );

  const isTabMode = activeMode === "tabs" && Boolean(selectedTab);

  // Verificar status do caixa ao montar
  useEffect(() => {
    async function checkCaixa() {
      // Se a sessão ainda estiver carregando, aguarda
      if (status === "loading") return;

      // Se for Admin ou Master, libera o acesso direto (sem precisar de caixa)
      if (session?.user?.role === "admin" || session?.user?.role === "master") {
        setCaixaFechado(false);
        setVerificandoCaixa(false);
        return;
      }

      try {
        const res = await fetch("/api/caixa", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          // Se não tiver caixa aberto, ou data for null, bloqueia
          if (!data.caixaAberto) {
            setCaixaFechado(true);
          } else {
            setCaixaFechado(false);
          }
        } else {
          // Se deu erro (401, 500, etc), bloqueia por segurança
          console.error("Erro na resposta da API de caixa");
          setCaixaFechado(true);
        }
      } catch (error) {
        console.error("Erro ao verificar caixa", error);

        // Se estiver offline, LIBERA o acesso para vender
        if (!navigator.onLine) {
          setCaixaFechado(false);
        } else {
          // Se online e deu erro, bloqueia por segurança
          setCaixaFechado(true);
        }
      } finally {
        setVerificandoCaixa(false);
      }
    }
    checkCaixa();
  }, [session, status]);

  const handleTabSaleSuccess = useCallback(async () => {
    if (!isTabMode || !selectedTab || !empresaId) return;
    const deleted = await deleteOpenTab(selectedTab.id, empresaId);
    if (deleted.ok) {
      setSelectedTabId(null);
      await refreshOpenTabs();
    }
  }, [isTabMode, selectedTab, empresaId, refreshOpenTabs]);

  const {
    filteredProducts,
    cart,
    searchTerm,
    setSearchTerm,
    loading,
    finalizing,
    paymentError,
    setPaymentError,
    showSuccessScreen,
    lastSaleTotal,
    isOffline,
    searchInputRef,
    addToCart,
    updateCartItemQuantity,
    updateCartItemDesconto,
    removeFromCart,
    clearCart,
    finalizarVenda,
    handleNewSale,
    lastPaymentMethod,
    lastValorRecebido,
    lastTroco,
    sortOption,
    setSortOption,
    // Multi-payment
    payments,
    addPayment,
    removePayment,
    clearPayments,
    valorRestante,
    trocoTotal,
    total,
    lastPayments,
    lastCartItems,
  } = usePOS({
    activeItems: isTabMode && selectedTab ? selectedTab.items : null,
    onSaleSuccess: isTabMode ? handleTabSaleSuccess : undefined,
  });

  const displayedCart = isTabMode && selectedTab ? selectedTab.items : cart;
  const displayedTotal = isTabMode && selectedTab ? selectedTab.total : total;

  const handleModeChange = (nextMode: string) => {
    const mode = nextMode === "tabs" ? "tabs" : "quick";
    if (mode === activeMode) return;
    clearPayments();
    setPaymentError(false);
    setActiveMode(mode);
  };

  const handleSelectTab = (tab: OpenTabLocal) => {
    clearPayments();
    setPaymentError(false);
    setSelectedTabId(tab.id);
  };

  const handleClearSelectedTab = () => {
    clearPayments();
    setPaymentError(false);
    setSelectedTabId(null);
  };

  const handleAddProduct = async (product: Product) => {
    if (!isTabMode || !selectedTab) {
      addToCart(product);
      return;
    }
    if (!empresaId) return;

    const result = await addProductToOpenTab(selectedTab.id, empresaId, product);
    if (!result.ok) {
      toast({
        title: "Não foi possível adicionar",
        description: result.error || "Erro ao adicionar produto na conta.",
        variant: "destructive",
      });
      return;
    }
    await refreshOpenTabs();
  };

  const handleUpdateQuantity = async (productId: string, quantity: number) => {
    if (!isTabMode || !selectedTab) {
      updateCartItemQuantity(productId, quantity);
      return;
    }
    if (!empresaId) return;

    const result = await updateOpenTabItemQuantity(
      selectedTab.id,
      empresaId,
      productId,
      quantity,
    );
    if (!result.ok) {
      toast({
        title: "Estoque Insuficiente",
        description: result.error || "Erro ao atualizar quantidade.",
        variant: "destructive",
      });
      return;
    }
    await refreshOpenTabs();
  };

  const handleUpdateDiscount = async (productId: string, discount: number) => {
    if (!isTabMode || !selectedTab) {
      updateCartItemDesconto(productId, discount);
      return;
    }
    if (!empresaId) return;

    const result = await updateOpenTabItemDiscount(
      selectedTab.id,
      empresaId,
      productId,
      discount,
    );
    if (!result.ok) {
      toast({
        title: "Desconto inválido",
        description: result.error || "Erro ao aplicar desconto.",
        variant: "destructive",
      });
      return;
    }
    await refreshOpenTabs();
  };

  const handleRemoveItem = async (productId: string) => {
    if (!isTabMode || !selectedTab) {
      removeFromCart(productId);
      return;
    }
    if (!empresaId) return;

    await removeOpenTabItem(selectedTab.id, empresaId, productId);
    await refreshOpenTabs();
  };

  const handleClearCurrent = async () => {
    if (!isTabMode || !selectedTab) {
      clearCart();
      return;
    }
    if (!empresaId) return;

    for (const item of selectedTab.items) {
      await removeOpenTabItem(selectedTab.id, empresaId, item.product.id);
    }
    clearPayments();
    await refreshOpenTabs();
  };

  const openCreateModal = (source: "new" | "from_cart") => {
    setCreateSource(source);
    setTabNameInput("");
    setTabObsInput("");
    setTabFormError(null);
    setCreateModalOpen(true);
  };

  const handleConfirmCreateTab = async (e: React.FormEvent) => {
    e.preventDefault();
    setTabFormError(null);

    if (!tabNameInput.trim()) {
      setTabFormError("Informe o nome ou identificação da conta.");
      return;
    }
    if (!empresaId || !userId) {
      setTabFormError("Sessão do operador não identificada.");
      return;
    }

    setSavingTabModal(true);
    try {
      const result = await createOpenTab({
        empresaId,
        userId,
        nome: tabNameInput.trim(),
        observacao: tabObsInput.trim() || undefined,
        items: createSource === "from_cart" ? cart : [],
      });

      if (!result.ok || !result.tab) {
        setTabFormError(result.error || "Não foi possível criar a conta.");
        return;
      }

      if (createSource === "from_cart") {
        clearCart();
      } else {
        clearPayments();
      }

      await refreshOpenTabs();
      setSelectedTabId(result.tab.id);
      setActiveMode("tabs");
      setCreateModalOpen(false);
      toast({
        title: "Conta em aberto criada",
        description: `Comanda "${result.tab.nome}" salva localmente.`,
      });
    } finally {
      setSavingTabModal(false);
    }
  };

  const openEditModal = (tab: OpenTabLocal) => {
    setEditingTabId(tab.id);
    setTabNameInput(tab.nome);
    setTabObsInput(tab.observacao || "");
    setTabFormError(null);
    setEditModalOpen(true);
  };

  const handleConfirmEditTab = async (e: React.FormEvent) => {
    e.preventDefault();
    setTabFormError(null);

    if (!tabNameInput.trim()) {
      setTabFormError("Informe um nome válido para a conta.");
      return;
    }
    if (!editingTabId || !empresaId) return;

    setSavingTabModal(true);
    try {
      const result = await updateOpenTabMeta(editingTabId, empresaId, {
        nome: tabNameInput.trim(),
        observacao: tabObsInput.trim(),
      });

      if (!result.ok) {
        setTabFormError(result.error || "Erro ao atualizar conta.");
        return;
      }

      await refreshOpenTabs();
      setEditModalOpen(false);
      toast({
        title: "Conta atualizada",
        description: "Nome e observação salvos com sucesso.",
      });
    } finally {
      setSavingTabModal(false);
    }
  };

  const handleDeleteTab = async (tab: OpenTabLocal) => {
    if (!empresaId) return;
    const result = await deleteOpenTab(tab.id, empresaId);
    if (!result.ok) {
      toast({
        title: "Erro ao excluir",
        description: result.error || "Não foi possível excluir a conta.",
        variant: "destructive",
      });
      return;
    }
    if (selectedTabId === tab.id) {
      setSelectedTabId(null);
      clearPayments();
    }
    await refreshOpenTabs();
    toast({
      title: "Conta excluída",
      description: `Comanda "${tab.nome}" removida.`,
    });
  };

  const canScanBarcode =
    !showSuccessScreen &&
    !caixaFechado &&
    !finalizing &&
    !createModalOpen &&
    !editModalOpen &&
    (activeMode === "quick" || Boolean(selectedTab));

  useBarcodeScanner({
    onProductFound: (product) => {
      handleAddProduct(product);
      setSearchTerm("");
    },
    enabled: canScanBarcode,
  });

  // Atalhos de Teclado (Mantidos aqui pois dependem de refs e window events)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "F12") {
        e.preventDefault();
        if (displayedCart.length > 0) {
          const btn = document.getElementById("btn-finalizar-venda");
          if (btn) btn.click();
        }
      } else if (e.key === "Escape") {
        if (document.activeElement === searchInputRef.current) {
          setSearchTerm("");
          searchInputRef.current?.blur();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [displayedCart.length, searchInputRef, setSearchTerm]);

  if (showSuccessScreen) {
    return (
      <SaleSuccessScreen
        total={lastSaleTotal}
        paymentMethod={lastPaymentMethod}
        valorRecebido={lastValorRecebido}
        troco={lastTroco}
        payments={lastPayments}
        cartItems={lastCartItems}
        onNewSale={handleNewSale}
      />
    );
  }

  if (loading || verificandoCaixa) {
    return (
      <div className="p-6 max-w-7xl mx-auto">
        <AnimatedLoadingSkeleton />
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-4rem)] lg:overflow-hidden flex flex-col max-w-[1600px] mx-auto px-4 sm:px-6 pt-4 pb-20 lg:pb-6">
      <ClosedRegisterAlert
        open={caixaFechado}
        onRedirect={() => router.push("/dashboard")}
      />

      {finalizing && (
        <div className="fixed inset-0 z-50 bg-white/80 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center">
          <div className="bg-white dark:bg-zinc-900 p-6 rounded-xl shadow-xl border dark:border-zinc-800 flex flex-col items-center gap-4">
            <ClassicLoader className="w-12 h-12 border-4" />
            <p className="font-medium text-lg text-gray-700 dark:text-gray-300">
              Processando Venda...
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 h-auto lg:h-full lg:overflow-hidden">
        {/* Left Column: Products / Open Tabs (60%) */}
        <div className="lg:col-span-3 flex flex-col h-auto lg:h-full lg:overflow-hidden min-h-0">
          <div className="flex-none space-y-4">
            <PageHeader
              title="Ponto de Venda"
              description={
                isOffline
                  ? "Modo Offline Ativo"
                  : "Selecione os produtos para venda"
              }
              actions={
                isOffline && (
                  <Badge variant="destructive" className="animate-pulse">
                    Sem Conexão
                  </Badge>
                )
              }
            />

            <Tabs
              value={activeMode}
              onValueChange={handleModeChange}
              className="w-full"
            >
              <TabsList className="grid w-full grid-cols-2 sm:w-auto sm:inline-grid">
                <TabsTrigger value="quick" className="gap-2">
                  <ShoppingCart className="h-4 w-4" />
                  Venda Rápida
                </TabsTrigger>
                <TabsTrigger value="tabs" className="gap-2">
                  <FolderOpen className="h-4 w-4" />
                  Contas em Aberto ({openTabs.length})
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {activeMode === "tabs" ? (
            <div className="flex-1 min-h-0 mt-4 flex flex-col gap-4 overflow-hidden">
              <OpenTabsPanel
                tabs={openTabs}
                selectedTab={selectedTab}
                loading={loadingTabs}
                onOpenCreateModal={() => openCreateModal("new")}
                onSelectTab={handleSelectTab}
                onClearSelectedTab={handleClearSelectedTab}
                onOpenEditModal={openEditModal}
                onDeleteTab={handleDeleteTab}
              />

              {selectedTab && (
                <div className="flex-1 min-h-0">
                  <ProductGrid
                    products={filteredProducts}
                    onAddToCart={handleAddProduct}
                    searchTerm={searchTerm}
                    onSearchChange={setSearchTerm}
                    searchInputRef={searchInputRef}
                    sortOption={sortOption}
                    onSortChange={setSortOption}
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 min-h-0 mt-4">
              <ProductGrid
                products={filteredProducts}
                onAddToCart={handleAddProduct}
                searchTerm={searchTerm}
                onSearchChange={setSearchTerm}
                searchInputRef={searchInputRef}
                sortOption={sortOption}
                onSortChange={setSortOption}
              />
            </div>
          )}
        </div>

        {/* Right Column: Cart (40%) - Desktop Only */}
        <div className="hidden lg:block lg:col-span-2 h-full min-h-0 sticky top-0">
          {activeMode === "tabs" && !selectedTab ? (
            <div className="h-full flex flex-col items-center justify-center bg-white dark:bg-[#182635] rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700 p-8 text-center">
              <FolderOpen className="h-12 w-12 text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-base font-semibold text-gray-700 dark:text-zinc-200">
                Nenhuma conta selecionada
              </p>
              <p className="text-sm text-gray-500 dark:text-zinc-400 mt-1 max-w-xs">
                Abra uma conta existente ao lado ou crie uma nova para adicionar itens e fechar o pagamento.
              </p>
            </div>
          ) : (
            <CartSummary
              cart={displayedCart}
              onUpdateQuantity={handleUpdateQuantity}
              onRemove={handleRemoveItem}
              onUpdateDiscount={handleUpdateDiscount}
              payments={payments}
              onAddPayment={addPayment}
              onRemovePayment={removePayment}
              valorRestante={valorRestante}
              trocoTotal={trocoTotal}
              onFinalize={() => finalizarVenda()}
              onClear={handleClearCurrent}
              isOffline={isOffline}
              finalizing={finalizing}
              paymentError={paymentError}
              setPaymentError={setPaymentError}
              total={displayedTotal}
              mode={isTabMode ? "tab" : "quick"}
              activeTabName={selectedTab?.nome ?? null}
              onSaveAsOpenTab={
                activeMode === "quick" ? () => openCreateModal("from_cart") : undefined
              }
              finalizeLabel={isTabMode ? "Fechar Conta" : undefined}
              allowOfflineFinalize={isTabMode}
            />
          )}
        </div>
      </div>

      {/* Mobile Cart Trigger & Sheet */}
      {(activeMode === "quick" || selectedTab) && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 p-4 bg-white dark:bg-zinc-900 border-t border-gray-200 dark:border-zinc-800 z-40 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)]">
          <Sheet>
            <SheetTrigger asChild>
              <Button className="w-full h-14 text-lg font-bold shadow-lg bg-primary hover:bg-primary/90 text-white rounded-xl flex items-center justify-between px-6">
                <div className="flex items-center gap-2 min-w-0">
                  {isTabMode ? (
                    <FolderOpen className="h-6 w-6 shrink-0" />
                  ) : (
                    <ShoppingCart className="h-6 w-6 shrink-0" />
                  )}
                  <span className="truncate">
                    {isTabMode && selectedTab
                      ? `${selectedTab.nome} (${displayedCart.length})`
                      : `${displayedCart.length} ${displayedCart.length === 1 ? "item" : "itens"}`}
                  </span>
                </div>
                <span className="shrink-0">R$ {displayedTotal.toFixed(2)}</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="bottom" className="h-[90vh] p-0 rounded-t-2xl">
              <div className="h-full pt-6">
                <CartSummary
                  cart={displayedCart}
                  onUpdateQuantity={handleUpdateQuantity}
                  onRemove={handleRemoveItem}
                  onUpdateDiscount={handleUpdateDiscount}
                  payments={payments}
                  onAddPayment={addPayment}
                  onRemovePayment={removePayment}
                  valorRestante={valorRestante}
                  trocoTotal={trocoTotal}
                  onFinalize={() => finalizarVenda()}
                  onClear={handleClearCurrent}
                  isOffline={isOffline}
                  finalizing={finalizing}
                  paymentError={paymentError}
                  setPaymentError={setPaymentError}
                  total={displayedTotal}
                  mode={isTabMode ? "tab" : "quick"}
                  activeTabName={selectedTab?.nome ?? null}
                  onSaveAsOpenTab={
                    activeMode === "quick"
                      ? () => openCreateModal("from_cart")
                      : undefined
                  }
                  finalizeLabel={isTabMode ? "Fechar Conta" : undefined}
                  allowOfflineFinalize={isTabMode}
                />
              </div>
            </SheetContent>
          </Sheet>
        </div>
      )}

      {/* Modal: Criar / Deixar em Aberto */}
      <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {createSource === "from_cart"
                ? "Deixar Venda em Aberto"
                : "Nova Conta em Aberto"}
            </DialogTitle>
            <DialogDescription>
              {createSource === "from_cart"
                ? "Informe quem ou qual mesa ficará vinculada aos itens do carrinho atual."
                : "Crie uma nova comanda ou mesa para ir adicionando produtos."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmCreateTab} noValidate className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="open-tab-name">Nome / Mesa</Label>
              <Input
                id="open-tab-name"
                value={tabNameInput}
                onChange={(e) => {
                  setTabNameInput(e.target.value);
                  if (tabFormError) setTabFormError(null);
                }}
                placeholder="Ex: Mesa 01 / João"
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="open-tab-obs">Observação (opcional)</Label>
              <Input
                id="open-tab-obs"
                value={tabObsInput}
                onChange={(e) => setTabObsInput(e.target.value)}
                placeholder="Ex: Sem gelo, área externa..."
              />
            </div>

            {tabFormError && (
              <p role="alert" className="text-xs text-red-500 dark:text-red-400">
                {tabFormError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateModalOpen(false)}
                disabled={savingTabModal}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={savingTabModal}>
                {savingTabModal ? "Salvando..." : "Salvar Conta"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Editar Nome / Observação da Conta */}
      <Dialog open={editModalOpen} onOpenChange={setEditModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Editar Conta em Aberto</DialogTitle>
            <DialogDescription>
              Atualize o nome ou a observação da comanda selecionada.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmEditTab} noValidate className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-tab-name">Nome / Mesa</Label>
              <Input
                id="edit-tab-name"
                value={tabNameInput}
                onChange={(e) => {
                  setTabNameInput(e.target.value);
                  if (tabFormError) setTabFormError(null);
                }}
                placeholder="Ex: Mesa 01 / João"
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-tab-obs">Observação (opcional)</Label>
              <Input
                id="edit-tab-obs"
                value={tabObsInput}
                onChange={(e) => setTabObsInput(e.target.value)}
                placeholder="Ex: Sem gelo, área externa..."
              />
            </div>

            {tabFormError && (
              <p role="alert" className="text-xs text-red-500 dark:text-red-400">
                {tabFormError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditModalOpen(false)}
                disabled={savingTabModal}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={savingTabModal}>
                {savingTabModal ? "Salvando..." : "Atualizar Conta"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
