import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import bcrypt from "bcryptjs";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.empresaId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { role } = session.user;
    if (role !== "admin" && role !== "master") {
      return NextResponse.json(
        { error: "Apenas administradores podem consultar essa configuração." },
        { status: 403 },
      );
    }

    const empresa = await prisma.empresa.findUnique({
      where: { id: session.user.empresaId },
      select: { senhaAutorizacao: true },
    });

    return NextResponse.json({
      configured: Boolean(empresa?.senhaAutorizacao),
    });
  } catch (error) {
    console.error("Erro ao consultar senha de autorização:", error);
    return NextResponse.json(
      { error: "Erro interno do servidor" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.empresaId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { role } = session.user;
    if (role !== "admin" && role !== "master") {
      return NextResponse.json(
        { error: "Apenas administradores podem alterar essa senha." },
        { status: 403 },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Corpo da requisição inválido." },
        { status: 400 },
      );
    }

    const password =
      body && typeof body === "object" && "password" in body
        ? (body as { password?: unknown }).password
        : undefined;

    if (typeof password !== "string" || password.length < 4) {
      return NextResponse.json(
        { error: "A senha deve ter pelo menos 4 caracteres." },
        { status: 400 },
      );
    }

    // Hash da senha antes de salvar
    const hashedPassword = await bcrypt.hash(password, 10);

    await prisma.empresa.update({
      where: { id: session.user.empresaId },
      data: {
        senhaAutorizacao: hashedPassword,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Senha de autorização atualizada com sucesso.",
    });
  } catch (error) {
    console.error("Erro ao salvar senha de autorização:", error);
    return NextResponse.json(
      { error: "Erro interno do servidor" },
      { status: 500 },
    );
  }
}