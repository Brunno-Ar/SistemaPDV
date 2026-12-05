import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ConfiguracoesPage from "@/app/(funcionario)/configuracoes/page";
import { useSession } from "next-auth/react";
import "@testing-library/jest-dom";

jest.mock("next-auth/react", () => ({
  useSession: jest.fn(),
}));

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

jest.mock("@/components/ui/skeleton", () => ({
  Skeleton: ({ className }: { className?: string }) => (
    <div data-testid="skeleton" className={className} />
  ),
}));

const mockResponse = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

function setupSession(role: string, empresaId: string | undefined = "emp_1") {
  jest.mocked(useSession).mockReturnValue({
    data: {
      user: {
        id: "user_1",
        name: "Admin",
        email: "admin@test.com",
        role,
        empresaId,
      },
    },
    status: "authenticated",
  } as any);
}

describe("ConfiguracoesPage - Senha de Autorização do Caixa (Gerente)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("exibe card para admin e carrega status não configurado via GET", async () => {
    setupSession("admin");
    const fetchMock = jest.fn(async (url: string) => {
      if (url === "/api/admin/config/auth-password") {
        return mockResponse(200, { configured: false });
      }
      return mockResponse(200, { empresa: { id: "emp_1", nome: "Loja" } });
    });
    (global.fetch as jest.Mock) = fetchMock;

    render(<ConfiguracoesPage />);

    await waitFor(() =>
      expect(
        screen.getByText("Senha de Autorização do Caixa (Gerente)"),
      ).toBeInTheDocument(),
    );

    await waitFor(() =>
      expect(
        screen.getByText("Usando senha padrão do administrador"),
      ).toBeInTheDocument(),
    );

    expect(
      screen.getByText(
        "Usada para liberar fechamento de caixa quando houver divergência.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Nova Senha de Autorização")).toHaveAttribute(
      "type",
      "password",
    );
  });

  it("exibe badge configurada quando GET retorna configured=true", async () => {
    setupSession("admin");
    const fetchMock = jest.fn(async (url: string) => {
      if (url === "/api/admin/config/auth-password") {
        return mockResponse(200, { configured: true });
      }
      return mockResponse(200, { empresa: { id: "emp_1", nome: "Loja" } });
    });
    (global.fetch as jest.Mock) = fetchMock;

    render(<ConfiguracoesPage />);

    await waitFor(() =>
      expect(
        screen.getByText("Senha personalizada configurada"),
      ).toBeInTheDocument(),
    );
  });

  it.each(["caixa", "gerente"])(
    "oculta card e não chama /api/admin/config/auth-password para role %s",
    async (role) => {
      setupSession(role);
      const fetchMock = jest.fn();
      (global.fetch as jest.Mock) = fetchMock;

      render(<ConfiguracoesPage />);

      await waitFor(() =>
        expect(screen.getByText("Configurações")).toBeInTheDocument(),
      );

      expect(
        screen.queryByText("Senha de Autorização do Caixa (Gerente)"),
      ).not.toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalledWith(
        "/api/admin/config/auth-password",
      );
    },
  );

  it("valida mínimo de 4 caracteres sem enviar POST", async () => {
    setupSession("admin");
    const fetchMock = jest.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      if (url === "/api/admin/config/auth-password") {
        return mockResponse(200, { configured: false });
      }
      return mockResponse(200, { empresa: { id: "emp_1", nome: "Loja" } });
    });
    (global.fetch as jest.Mock) = fetchMock;

    render(<ConfiguracoesPage />);

    await waitFor(() =>
      screen.getByLabelText("Nova Senha de Autorização"),
    );

    fireEvent.change(screen.getByLabelText("Nova Senha de Autorização"), {
      target: { value: "123" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar Senha de Autorização" }),
    );

    await waitFor(() =>
      expect(
        screen.getByText(
          "A senha de autorização deve ter pelo menos 4 caracteres",
        ),
      ).toBeInTheDocument(),
    );

    const postCalls = fetchMock.mock.calls.filter(
      (call: [string | URL | Request, RequestInit?]) =>
        call[0] === "/api/admin/config/auth-password" &&
        call[1]?.method === "POST",
    );
    expect(postCalls).toHaveLength(0);
  });

  it("envia POST com senha válida e atualiza indicador para configurada", async () => {
    setupSession("admin");
    const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/admin/config/auth-password" && init?.method === "POST") {
        return mockResponse(200, {
          success: true,
          message: "Senha de autorização atualizada com sucesso.",
        });
      }
      if (url === "/api/admin/config/auth-password") {
        return mockResponse(200, { configured: false });
      }
      return mockResponse(200, { empresa: { id: "emp_1", nome: "Loja" } });
    });
    (global.fetch as jest.Mock) = fetchMock;

    render(<ConfiguracoesPage />);

    await waitFor(() =>
      screen.getByText("Usando senha padrão do administrador"),
    );

    const input = screen.getByLabelText("Nova Senha de Autorização");
    fireEvent.change(input, { target: { value: "9876" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Salvar Senha de Autorização" }),
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/config/auth-password",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ password: "9876" }),
        }),
      ),
    );

    await waitFor(() =>
      expect(
        screen.getByText("Senha personalizada configurada"),
      ).toBeInTheDocument(),
    );
    expect(input).toHaveValue("");
  });
});
