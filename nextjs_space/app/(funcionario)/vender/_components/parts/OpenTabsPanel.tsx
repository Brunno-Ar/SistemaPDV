"use client";

import { useState } from "react";
import { OpenTabLocal } from "@/lib/open-tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ArrowLeft,
  Clock,
  FolderOpen,
  Pencil,
  Plus,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";

interface OpenTabsPanelProps {
  tabs: OpenTabLocal[];
  selectedTab: OpenTabLocal | null;
  loading?: boolean;
  onOpenCreateModal: () => void;
  onSelectTab: (tab: OpenTabLocal) => void;
  onClearSelectedTab: () => void;
  onOpenEditModal: (tab: OpenTabLocal) => void;
  onDeleteTab: (tab: OpenTabLocal) => Promise<void> | void;
}

function getItemsUnitsCount(tab: OpenTabLocal): number {
  return tab.items.reduce((acc, item) => acc + Number(item.quantidade || 0), 0);
}

function formatTabDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function OpenTabsPanel({
  tabs,
  selectedTab,
  loading = false,
  onOpenCreateModal,
  onSelectTab,
  onClearSelectedTab,
  onOpenEditModal,
  onDeleteTab,
}: OpenTabsPanelProps) {
  const [tabPendingDelete, setTabPendingDelete] = useState<OpenTabLocal | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleConfirmDelete = async () => {
    if (!tabPendingDelete) return;
    setDeleting(true);
    try {
      await onDeleteTab(tabPendingDelete);
      setTabPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  if (selectedTab) {
    const unitsCount = getItemsUnitsCount(selectedTab);
    return (
      <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/90 dark:bg-blue-950/30 p-3.5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-blue-900 dark:text-blue-100">
                <FolderOpen className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                Conta em Aberto: {selectedTab.nome}
              </span>
              <Badge
                variant="secondary"
                className="bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200"
              >
                {unitsCount} {unitsCount === 1 ? "item" : "itens"} · R$ {selectedTab.total.toFixed(2)}
              </Badge>
            </div>
            {selectedTab.observacao && (
              <p className="text-xs text-blue-800/80 dark:text-blue-300/80 truncate">
                Obs.: {selectedTab.observacao}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenEditModal(selectedTab)}
              className="bg-white dark:bg-zinc-900 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 hover:bg-blue-100/70 dark:hover:bg-blue-900/50"
            >
              <Pencil className="h-3.5 w-3.5 mr-1.5" />
              Editar nome
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClearSelectedTab}
              className="bg-white dark:bg-zinc-900 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 hover:bg-blue-100/70 dark:hover:bg-blue-900/50"
            >
              <ArrowLeft className="h-3.5 w-3.5 mr-1.5" />
              Trocar conta
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900 dark:text-zinc-100">
            Contas em Aberto
          </h2>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Selecione uma comanda ou mesa para lançar itens ou fechar o pagamento.
          </p>
        </div>
        <Button
          type="button"
          onClick={onOpenCreateModal}
          className="bg-primary hover:bg-primary/90 text-white shrink-0"
        >
          <Plus className="h-4 w-4 mr-1.5" />
          Nova Conta em Aberto
        </Button>
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm text-gray-500 dark:text-zinc-400">
          Carregando contas em aberto...
        </div>
      ) : tabs.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 dark:border-zinc-800 bg-white/70 dark:bg-zinc-900/40 p-8 text-center">
          <UtensilsCrossed className="h-10 w-10 text-gray-300 dark:text-zinc-600 mb-3" />
          <p className="text-sm font-semibold text-gray-700 dark:text-zinc-200">
            Nenhuma conta em aberto no momento
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1 max-w-sm">
            Crie uma comanda agora ou use &quot;Deixar em Aberto&quot; na Venda Rápida.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 overflow-y-auto pb-24 lg:pb-4 pr-1">
          {tabs.map((tab) => {
            const unitsCount = getItemsUnitsCount(tab);
            return (
              <div
                key={tab.id}
                className="flex flex-col justify-between rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#182635] p-4 shadow-sm hover:shadow-md transition-shadow gap-3"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-base text-gray-900 dark:text-white truncate">
                      {tab.nome}
                    </h3>
                    <span className="font-bold text-base text-emerald-700 dark:text-emerald-400 shrink-0">
                      R$ {tab.total.toFixed(2)}
                    </span>
                  </div>

                  {tab.observacao && (
                    <p className="text-xs text-gray-500 dark:text-zinc-400 line-clamp-2">
                      {tab.observacao}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-zinc-400 pt-1">
                    <span>
                      {unitsCount} {unitsCount === 1 ? "item" : "itens"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {formatTabDate(tab.updatedAt)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-gray-100 dark:border-zinc-800">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => onSelectTab(tab)}
                    className="flex-1 bg-primary hover:bg-primary/90 text-white"
                  >
                    <FolderOpen className="h-4 w-4 mr-1.5" />
                    Abrir
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setTabPendingDelete(tab)}
                    aria-label={`Excluir conta ${tab.nome}`}
                    className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-4 w-4 mr-1" />
                    Excluir
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AlertDialog
        open={Boolean(tabPendingDelete)}
        onOpenChange={(isOpen) => {
          if (!isOpen && !deleting) setTabPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir conta em aberto?</AlertDialogTitle>
            <AlertDialogDescription>
              A conta{" "}
              <strong className="text-gray-900 dark:text-white">
                {tabPendingDelete?.nome}
              </strong>{" "}
              será removida localmente sem registrar venda nem alterar o estoque.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleConfirmDelete();
              }}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {deleting ? "Excluindo..." : "Confirmar Exclusão"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
