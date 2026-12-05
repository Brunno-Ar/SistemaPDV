/**
 * @jest-environment node
 *
 * Testes para GET e POST /api/admin/config/auth-password:
 * - Autenticação (401 sem sessão ou sem empresaId)
 * - RBAC (403 para caixa e gerente; permitido para admin e master com empresaId)
 * - Validação de senha (>= 4 caracteres, string obrigatória)
 * - Resposta segura em GET ({ configured: boolean }), sem nunca expor hash/senha
 */

jest.mock("next-auth", () => ({
  getServerSession: jest.fn(),
  default: jest.fn(() => ({})),
}));

jest.mock("@/lib/auth", () => ({
  authOptions: {},
}));

jest.mock("@/lib/db", () => ({
  prisma: {
    empresa: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  },
}));

jest.mock("bcryptjs", () => ({
  hash: jest.fn(),
}));

import { getServerSession } from "next-auth";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { GET, POST } from "@/app/api/admin/config/auth-password/route";

const sessaoMock = getServerSession as jest.Mock;
const findUniqueMock = prisma.empresa.findUnique as jest.Mock;
const updateMock = prisma.empresa.update as jest.Mock;
const bcryptHashMock = bcrypt.hash as jest.Mock;

describe("/api/admin/config/auth-password", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sessaoMock.mockResolvedValue({
      user: {
        id: "user-admin-1",
        role: "admin",
        empresaId: "empresa-123",
      },
    });
    findUniqueMock.mockResolvedValue({
      senhaAutorizacao: "$2a$10$hashSuperSecretoNuncaExposto",
    });
    bcryptHashMock.mockResolvedValue("$2a$10$novoHashGerado");
    updateMock.mockResolvedValue({ id: "empresa-123" });
  });

  describe("GET", () => {
    it("retorna 401 quando nao ha sessao", async () => {
      sessaoMock.mockResolvedValue(null);

      const res = await GET();
      expect(res.status).toBe(401);
      expect(findUniqueMock).not.toHaveBeenCalled();
    });

    it("retorna 401 quando sessao nao possui empresaId", async () => {
      sessaoMock.mockResolvedValue({
        user: { id: "user-1", role: "admin", empresaId: null },
      });

      const res = await GET();
      expect(res.status).toBe(401);
      expect(findUniqueMock).not.toHaveBeenCalled();
    });

    it("retorna 403 para papel caixa", async () => {
      sessaoMock.mockResolvedValue({
        user: { id: "u-caixa", role: "caixa", empresaId: "empresa-123" },
      });

      const res = await GET();
      expect(res.status).toBe(403);
      expect(findUniqueMock).not.toHaveBeenCalled();
    });

    it("retorna 403 para papel gerente", async () => {
      sessaoMock.mockResolvedValue({
        user: { id: "u-gerente", role: "gerente", empresaId: "empresa-123" },
      });

      const res = await GET();
      expect(res.status).toBe(403);
      expect(findUniqueMock).not.toHaveBeenCalled();
    });

    it("retorna 200 com configured: true para admin sem vazar hash nem senha", async () => {
      const res = await GET();
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json).toEqual({ configured: true });
      expect(JSON.stringify(json)).not.toContain("$2a$");
      expect(JSON.stringify(json)).not.toContain("hashSuperSecreto");
      expect(json.senhaAutorizacao).toBeUndefined();

      expect(findUniqueMock).toHaveBeenCalledWith({
        where: { id: "empresa-123" },
        select: { senhaAutorizacao: true },
      });
    });

    it("retorna 200 com configured: false quando empresa nao tem senhaAutorizacao definida", async () => {
      findUniqueMock.mockResolvedValue({ senhaAutorizacao: null });

      const res = await GET();
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json).toEqual({ configured: false });
    });

    it("permite acesso para master vinculado a empresaId", async () => {
      sessaoMock.mockResolvedValue({
        user: { id: "u-master", role: "master", empresaId: "empresa-999" },
      });
      findUniqueMock.mockResolvedValue({ senhaAutorizacao: null });

      const res = await GET();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ configured: false });
      expect(findUniqueMock).toHaveBeenCalledWith({
        where: { id: "empresa-999" },
        select: { senhaAutorizacao: true },
      });
    });
  });

  describe("POST", () => {
    it("retorna 401 sem sessao ou sem empresaId", async () => {
      sessaoMock.mockResolvedValue(null);

      const req = new NextRequest("http://localhost/api/admin/config/auth-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "1234" }),
      });

      const res = await POST(req);
      expect(res.status).toBe(401);
      expect(updateMock).not.toHaveBeenCalled();
    });

    it("retorna 403 para caixa e gerente", async () => {
      for (const role of ["caixa", "gerente"]) {
        sessaoMock.mockResolvedValue({
          user: { id: `u-${role}`, role, empresaId: "empresa-123" },
        });

        const req = new NextRequest("http://localhost/api/admin/config/auth-password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password: "1234" }),
        });

        const res = await POST(req);
        expect(res.status).toBe(403);
      }
      expect(updateMock).not.toHaveBeenCalled();
    });

    it("retorna 400 quando senha tem menos de 4 caracteres", async () => {
      const req = new NextRequest("http://localhost/api/admin/config/auth-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "123" }),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      expect(bcryptHashMock).not.toHaveBeenCalled();
      expect(updateMock).not.toHaveBeenCalled();
    });

    it("salva hash bcrypt e retorna 200 sem expor senha ou hash para admin", async () => {
      const req = new NextRequest("http://localhost/api/admin/config/auth-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "nova-senha-segura" }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(JSON.stringify(json)).not.toContain("nova-senha-segura");
      expect(JSON.stringify(json)).not.toContain("$2a$");

      expect(bcryptHashMock).toHaveBeenCalledWith("nova-senha-segura", 10);
      expect(updateMock).toHaveBeenCalledWith({
        where: { id: "empresa-123" },
        data: { senhaAutorizacao: "$2a$10$novoHashGerado" },
      });
    });
  });
});