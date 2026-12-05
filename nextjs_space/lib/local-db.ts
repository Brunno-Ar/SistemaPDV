import Dexie, { Table } from "dexie";

export interface ProductLocal {
  id: string;
  nome: string;
  sku: string;
  precoVenda: number;
  estoqueAtual: number;
  imagemUrl?: string | null;
}

export interface OfflineSale {
  id?: number;
  payload: any;
  timestamp: number;
}

export interface OpenTabItem {
  product: ProductLocal;
  quantidade: number;
  descontoAplicado: number;
  subtotal: number;
  precoUnitarioNoMomento: number;
}

export interface OpenTabLocal {
  id: string;
  empresaId: string;
  userId: string;
  nome: string;
  observacao?: string;
  items: OpenTabItem[];
  total: number;
  createdAt: number;
  updatedAt: number;
}

export class FlowPDVDatabase extends Dexie {
  products!: Table<ProductLocal, string>;
  offlineSales!: Table<OfflineSale, number>;
  openTabs!: Table<OpenTabLocal, string>;

  constructor() {
    super("FlowPDVDB");
    this.version(1).stores({
      products: "id, nome, sku", // id is primary key
      offlineSales: "++id, timestamp",
    });
    this.version(2).stores({
      products: "id, nome, sku",
      offlineSales: "++id, timestamp",
      openTabs: "id, empresaId, updatedAt",
    });
  }
}

export const db = new FlowPDVDatabase();