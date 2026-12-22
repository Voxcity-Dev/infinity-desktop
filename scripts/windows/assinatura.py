#!/usr/bin/env python3
"""Utilitario de selecao, verificacao e metadados de assinatura Windows (Infinity Desktop).

Usado pelo workflow `.github/workflows/infinity-desktop-windows.yml` (Card #54341):
  - inspeciona o Security Directory (Data Directory #4) dos binarios PE para separar
    binarios sem assinatura (assinados com Certum OV via `ssign`) de DLLs terceiras
    ja assinadas (ex.: `d3dcompiler_47.dll` da Microsoft, preservadas intactas);
  - exige que `Infinity.exe`, `resources/elevate.exe` e extras obrigatorios (como o
    desinstalador `Uninstall-Infinity.exe`) existam e estejam prontos para assinatura;
  - verifica assinaturas com `signtool verify /pa /tw /v` exigindo SHA-256,
    timestamp RFC 3161 e editor esperado;
  - recalcula e valida `latest.yml` (SHA-512 Base64 + tamanho exato) e
    `Infinity-Setup.exe.blockmap` (gzip JSON cuja soma dos blocos bate com o .exe).
"""

from __future__ import annotations

import argparse
import base64
import glob
import gzip
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Sequence

BINARIOS_PROPRIOS_OBRIGATORIOS = ("infinity.exe", "resources/elevate.exe")
EXTENSOES_PE = frozenset({".exe", ".dll"})
NOME_INSTALADOR_PADRAO = "Infinity-Setup.exe"
NOME_BLOCKMAP_PADRAO = "Infinity-Setup.exe.blockmap"
NOME_LATEST_YML = "latest.yml"


def inspecionar_pe_assinatura(caminho: Path) -> tuple[int, int]:
    """Retorna `(cert_table_offset, cert_table_size)` do PE Security Directory (#4)."""
    if not caminho.is_file():
        raise FileNotFoundError(f"arquivo PE nao encontrado: {caminho}")
    tamanho = caminho.stat().st_size
    if tamanho < 0x40:
        raise ValueError(f"arquivo pequeno demais para cabecalho DOS/PE: {caminho} ({tamanho} B)")

    with caminho.open("rb") as fh:
        dos = fh.read(0x40)
        if dos[:2] != b"MZ":
            raise ValueError(f"assinatura MZ ausente em {caminho}")
        e_lfanew = struct.unpack_from("<I", dos, 0x3C)[0]
        if e_lfanew + 26 > tamanho:
            raise ValueError(f"e_lfanew fora do arquivo em {caminho}: {e_lfanew}")
        fh.seek(e_lfanew)
        cab = fh.read(256)

    if len(cab) < 26 or cab[:4] != b"PE\x00\x00":
        raise ValueError(f"assinatura PE ausente em {caminho}")

    magic = struct.unpack_from("<H", cab, 24)[0]
    if magic == 0x20B:  # PE32+ (64-bit)
        num_rva_off = 24 + 108
        dd_off = 24 + 112
    elif magic == 0x10B:  # PE32 (32-bit)
        num_rva_off = 24 + 92
        dd_off = 24 + 96
    else:
        raise ValueError(f"magic PE desconhecido em {caminho}: 0x{magic:x}")

    if len(cab) < num_rva_off + 4:
        raise ValueError(f"cabecalho opcional PE truncado em {caminho}")

    num_rva = struct.unpack_from("<I", cab, num_rva_off)[0]
    if num_rva <= 4:
        return (0, 0)

    sec_dir_off = dd_off + 4 * 8
    if len(cab) < sec_dir_off + 8:
        raise ValueError(f"Security Directory PE truncado em {caminho}")

    cert_off, cert_size = struct.unpack_from("<II", cab, sec_dir_off)
    return (int(cert_off), int(cert_size))


def _tem_assinatura_pe(caminho: Path) -> bool:
    cert_off, cert_size = inspecionar_pe_assinatura(caminho)
    return cert_off > 0 and cert_size > 0


def listar_alvos_unpacked(
    pasta: Path,
    extras: Sequence[Path] = (),
) -> tuple[list[Path], list[Path]]:
    """Separa PE internos sem assinatura (para assinar) de terceiros ja assinados."""
    if not pasta.is_dir():
        raise FileNotFoundError(f"pasta win-unpacked nao encontrada: {pasta}")

    encontrados_rel: dict[str, Path] = {}
    for root, dirs, files in os.walk(pasta):
        dirs.sort(key=str.lower)
        root_path = Path(root)
        for nome in sorted(files, key=str.lower):
            arq = root_path / nome
            if arq.suffix.lower() not in EXTENSOES_PE:
                continue
            rel_posix = arq.relative_to(pasta).as_posix().lower()
            encontrados_rel[rel_posix] = arq

    faltando = [rel for rel in BINARIOS_PROPRIOS_OBRIGATORIOS if rel not in encontrados_rel]
    if faltando:
        raise FileNotFoundError(
            f"binarios obrigatorios ausentes em {pasta}: {', '.join(faltando)}"
        )

    para_assinar: list[Path] = []
    preservados: list[Path] = []
    vistos: set[Path] = set()

    for rel_posix, arq in sorted(encontrados_rel.items()):
        ja_assinado = _tem_assinatura_pe(arq)
        if rel_posix in BINARIOS_PROPRIOS_OBRIGATORIOS:
            if ja_assinado:
                raise RuntimeError(
                    f"binario proprio obrigatorio ja veio assinado antes da etapa de assinatura: {arq}"
                )
            para_assinar.append(arq)
        elif ja_assinado:
            preservados.append(arq)
        else:
            para_assinar.append(arq)
        vistos.add(arq.resolve())

    for extra in extras:
        if not extra.is_file():
            raise FileNotFoundError(f"binario extra obrigatorio nao encontrado: {extra}")
        if _tem_assinatura_pe(extra):
            raise RuntimeError(
                f"binario extra obrigatorio ja veio assinado antes da etapa de assinatura: {extra}"
            )
        res = extra.resolve()
        if res not in vistos:
            para_assinar.append(extra)
            vistos.add(res)

    para_assinar.sort(key=lambda p: p.as_posix().lower())
    preservados.sort(key=lambda p: p.as_posix().lower())
    return (para_assinar, preservados)


def _versao_windows_kit(caminho: str) -> tuple[int, ...]:
    match = re.search(r"[/\\](\d+(?:\.\d+)+)[/\\]x64[/\\]signtool\.exe$", caminho, re.IGNORECASE)
    if not match:
        return (0,)
    return tuple(int(p) for p in match.group(1).split("."))


def encontrar_signtool(explicito: str | None = None) -> str:
    """Localiza o signtool.exe do Windows SDK (maior versao x64) ou PATH."""
    if explicito:
        if Path(explicito).is_file():
            return explicito
        raise FileNotFoundError(f"signtool nao encontrado em --signtool: {explicito}")

    env_path = os.environ.get("SIGNTOOL_PATH", "").strip()
    if env_path and Path(env_path).is_file():
        return env_path

    for nome in ("signtool.exe", "signtool"):
        achado = shutil.which(nome)
        if achado:
            return achado

    padrao = r"C:\Program Files (x86)\Windows Kits\10\bin\*\x64\signtool.exe"
    candidatos = glob.glob(padrao)
    if candidatos:
        candidatos.sort(key=_versao_windows_kit, reverse=True)
        return candidatos[0]

    raise FileNotFoundError(
        "signtool.exe nao encontrado no PATH nem em Windows Kits 10 x64"
    )


def extrair_metadados_signtool(saida: str) -> dict[str, object]:
    """Extrai algoritmo de hash, editor e confirmacao de timestamp RFC 3161 do signtool /v."""
    linhas = saida.splitlines()
    em_cert_assinatura = False
    em_cert_timestamp = False
    issued_assinatura: list[str] = []
    issued_timestamp: list[str] = []
    linha_timestamp = ""
    algoritmo_hash = ""

    for linha in linhas:
        limpa = linha.strip()
        baixa = limpa.lower()
        if not algoritmo_hash:
            match_hash = re.match(r"^hash of file \(([^)]+)\):", baixa)
            if match_hash:
                algoritmo_hash = match_hash.group(1).strip()
                continue
        if baixa.startswith("signing certificate chain:"):
            em_cert_assinatura = True
            em_cert_timestamp = False
            continue
        if baixa.startswith("cross certificate chain:"):
            em_cert_assinatura = False
            em_cert_timestamp = False
            continue
        if baixa.startswith("the signature is timestamped:"):
            linha_timestamp = limpa.split(":", 1)[1].strip()
            em_cert_assinatura = False
            continue
        if baixa.startswith("timestamp verified by:"):
            em_cert_assinatura = False
            em_cert_timestamp = True
            continue
        if baixa.startswith("successfully verified:") or baixa.startswith("number of files"):
            em_cert_assinatura = False
            em_cert_timestamp = False
            continue
        if baixa.startswith("issued to:"):
            valor = limpa.split(":", 1)[1].strip()
            if em_cert_assinatura:
                issued_assinatura.append(valor)
            elif em_cert_timestamp:
                issued_timestamp.append(valor)

    return {
        "editor": issued_assinatura[-1] if issued_assinatura else "",
        "cadeia_editor": issued_assinatura,
        "algoritmo_hash": algoritmo_hash,
        "timestamp": linha_timestamp,
        "timestamper": issued_timestamp[-1] if issued_timestamp else "",
    }


def _sha256_arquivo(caminho: Path) -> str:
    h = hashlib.sha256()
    with caminho.open("rb") as fh:
        for bloco in iter(lambda: fh.read(65536), b""):
            h.update(bloco)
    return h.hexdigest()


def sha512_base64_arquivo(caminho: Path) -> str:
    h = hashlib.sha512()
    with caminho.open("rb") as fh:
        for bloco in iter(lambda: fh.read(65536), b""):
            h.update(bloco)
    return base64.b64encode(h.digest()).decode("ascii")


def verificar_arquivo(
    caminho: Path,
    signtool: str,
    editor_esperado: str | None = None,
    exigir_timestamp: bool = True,
    algoritmo_esperado: str | None = "sha256",
) -> dict[str, object]:
    """Verifica Authenticode (`/pa`) + SHA-256 + timestamp (`/tw`) de um unico arquivo."""
    if not caminho.is_file():
        raise RuntimeError(f"arquivo nao encontrado: {caminho}")
    tamanho = caminho.stat().st_size
    if tamanho <= 0:
        raise RuntimeError(f"arquivo vazio: {caminho}")

    cmd = [signtool, "verify", "/pa"]
    if exigir_timestamp:
        cmd.append("/tw")
    cmd.extend(["/v", str(caminho)])

    proc = subprocess.run(cmd, capture_output=True, text=True, errors="replace", check=False)
    saida = (proc.stdout or "") + "\n" + (proc.stderr or "")
    if proc.returncode != 0:
        raise RuntimeError(
            f"signtool verify falhou (rc={proc.returncode}) em {caminho}:\n{saida.strip()}"
        )

    meta = extrair_metadados_signtool(saida)
    editor = str(meta["editor"])
    algoritmo = str(meta["algoritmo_hash"])
    timestamp = str(meta["timestamp"])
    timestamper = str(meta["timestamper"])

    if not editor:
        raise RuntimeError(
            f"nao foi possivel identificar o editor (Signing Certificate Chain) em {caminho}:\n"
            f"{saida.strip()}"
        )
    if algoritmo_esperado and algoritmo.lower() != algoritmo_esperado.lower():
        raise RuntimeError(
            f"algoritmo de hash inesperado em {caminho}: "
            f"obtido {algoritmo!r}, esperado {algoritmo_esperado!r}"
        )
    if exigir_timestamp and (not timestamp or not timestamper):
        raise RuntimeError(
            f"assinatura sem timestamp RFC 3161 verificado em {caminho} "
            f"(timestamp={timestamp!r}, timestamper={timestamper!r})"
        )
    if editor_esperado and editor_esperado.lower() not in editor.lower():
        raise RuntimeError(
            f"editor inesperado em {caminho}: obtido {editor!r}, esperado conter {editor_esperado!r}"
        )

    return {
        "arquivo": str(caminho),
        "tamanho": tamanho,
        "sha256": _sha256_arquivo(caminho),
        "algoritmo_hash": algoritmo,
        "editor": editor,
        "timestamp": timestamp,
        "timestamper": timestamper,
    }


def verificar_varios(
    arquivos: Iterable[Path],
    signtool: str,
    editor_esperado: str | None = None,
    exigir_timestamp: bool = True,
    algoritmo_esperado: str | None = "sha256",
) -> list[dict[str, object]]:
    lista = list(arquivos)
    if not lista:
        raise RuntimeError("nenhum arquivo informado para verificacao")

    resultados: list[dict[str, object]] = []
    erros: list[str] = []
    for arq in lista:
        try:
            resultados.append(
                verificar_arquivo(
                    arq,
                    signtool=signtool,
                    editor_esperado=editor_esperado,
                    exigir_timestamp=exigir_timestamp,
                    algoritmo_esperado=algoritmo_esperado,
                )
            )
        except Exception as exc:
            erros.append(str(exc))

    if erros:
        raise RuntimeError("\n---\n".join(erros))
    return resultados


def validar_blockmap(blockmap_path: Path, tamanho_esperado: int) -> dict[str, object]:
    """Valida `.blockmap` (gzip JSON) garantindo que a soma dos blocos bate com o instalador."""
    if not blockmap_path.is_file() or blockmap_path.stat().st_size <= 0:
        raise RuntimeError(f"blockmap ausente ou vazio: {blockmap_path}")
    if tamanho_esperado <= 0:
        raise ValueError(f"tamanho esperado invalido: {tamanho_esperado}")

    try:
        with gzip.open(blockmap_path, "rb") as fh:
            bruto = fh.read()
        dados = json.loads(bruto.decode("utf-8"))
    except Exception as exc:
        raise RuntimeError(f"blockmap invalido ou corrompido em {blockmap_path}: {exc}") from exc

    if not isinstance(dados, dict):
        raise RuntimeError(f"estrutura JSON inesperada em {blockmap_path}")
    arquivos = dados.get("files")
    if not isinstance(arquivos, list) or not arquivos:
        raise RuntimeError(f"campo 'files' ausente ou vazio em {blockmap_path}")

    f0 = arquivos[0]
    if not isinstance(f0, dict):
        raise RuntimeError(f"entrada files[0] invalida em {blockmap_path}")
    sizes = f0.get("sizes")
    checksums = f0.get("checksums")
    if not isinstance(sizes, list) or not isinstance(checksums, list) or not sizes:
        raise RuntimeError(f"listas 'sizes'/'checksums' ausentes ou vazias em {blockmap_path}")
    if len(sizes) != len(checksums):
        raise RuntimeError(
            f"blockmap inconsistente em {blockmap_path}: {len(sizes)} sizes vs {len(checksums)} checksums"
        )
    if any(not isinstance(c, str) or not c.strip() for c in checksums):
        raise RuntimeError(f"blockmap contem checksum invalido em {blockmap_path}")
    if any(not isinstance(s, int) or isinstance(s, bool) or s <= 0 for s in sizes):
        raise RuntimeError(f"blockmap contem tamanho de bloco invalido em {blockmap_path}")

    soma = sum(sizes)
    if soma != tamanho_esperado:
        raise RuntimeError(
            f"soma dos blocos do blockmap ({soma} B) diverge do instalador ({tamanho_esperado} B)"
        )

    return {
        "version": dados.get("version"),
        "blocos": len(sizes),
        "tamanho_total": soma,
    }


def _limpar_scalar_yaml(valor: str) -> str:
    limpo = valor.strip()
    if len(limpo) >= 2 and ((limpo[0] == "'" and limpo[-1] == "'") or (limpo[0] == '"' and limpo[-1] == '"')):
        return limpo[1:-1]
    return limpo


def parsear_latest_yml(texto: str) -> dict[str, object]:
    """Faz parse stdlib do formato flat `latest.yml` gerado pelo electron-builder."""
    topo: dict[str, str] = {}
    arquivos: list[dict[str, object]] = []
    em_files = False
    atual: dict[str, object] | None = None

    for linha_bruta in texto.splitlines():
        if not linha_bruta.strip() or linha_bruta.lstrip().startswith("#"):
            continue
        indent = len(linha_bruta) - len(linha_bruta.lstrip(" "))
        limpa = linha_bruta.strip()

        if indent == 0:
            em_files = False
            atual = None
            if ":" not in limpa:
                raise ValueError(f"linha YAML invalida em latest.yml: {linha_bruta!r}")
            chave, resto = limpa.split(":", 1)
            chave = chave.strip()
            if chave == "files" and not resto.strip():
                em_files = True
            else:
                topo[chave] = _limpar_scalar_yaml(resto)
            continue

        if em_files:
            if limpa.startswith("- "):
                atual = {}
                arquivos.append(atual)
                limpa = limpa[2:].strip()
            if atual is None or ":" not in limpa:
                raise ValueError(f"entrada invalida em files de latest.yml: {linha_bruta!r}")
            chave, resto = limpa.split(":", 1)
            chave = chave.strip()
            val_str = _limpar_scalar_yaml(resto)
            if chave == "size":
                try:
                    atual[chave] = int(val_str)
                except ValueError as exc:
                    raise ValueError(f"size invalido em latest.yml: {val_str!r}") from exc
            else:
                atual[chave] = val_str

    return {
        "version": topo.get("version", ""),
        "path": topo.get("path", ""),
        "sha512": topo.get("sha512", ""),
        "releaseDate": topo.get("releaseDate", ""),
        "files": arquivos,
    }


def gerar_latest_yml(
    versao: str,
    installer_path: Path,
    nome_arquivo: str = NOME_INSTALADOR_PADRAO,
    release_date: str | None = None,
) -> tuple[str, dict[str, object]]:
    """Gera o conteudo de `latest.yml` com SHA-512 Base64 e tamanho exato do instalador."""
    versao = versao.strip()
    if not versao:
        raise ValueError("versao vazia")
    if not installer_path.is_file():
        raise FileNotFoundError(f"instalador nao encontrado: {installer_path}")
    tamanho = installer_path.stat().st_size
    if tamanho <= 0:
        raise RuntimeError(f"instalador vazio: {installer_path}")

    sha512 = sha512_base64_arquivo(installer_path)
    if not release_date:
        agora = datetime.now(timezone.utc)
        release_date = agora.strftime("%Y-%m-%dT%H:%M:%S.") + f"{agora.microsecond // 1000:03d}Z"

    conteudo = (
        f"version: {versao}\n"
        f"files:\n"
        f"  - url: {nome_arquivo}\n"
        f"    sha512: {sha512}\n"
        f"    size: {tamanho}\n"
        f"path: {nome_arquivo}\n"
        f"sha512: {sha512}\n"
        f"releaseDate: '{release_date}'\n"
    )
    meta = {
        "version": versao,
        "nome_arquivo": nome_arquivo,
        "sha512": sha512,
        "size": tamanho,
        "releaseDate": release_date,
    }
    return (conteudo, meta)


def atualizar_latest_yml(
    installer_path: Path,
    latest_yml_path: Path,
    versao: str,
    blockmap_path: Path | None = None,
    nome_arquivo: str = NOME_INSTALADOR_PADRAO,
) -> dict[str, object]:
    """Recalcula `latest.yml` a partir do instalador final (e valida `.blockmap` se informado)."""
    if not installer_path.is_file() or installer_path.stat().st_size <= 0:
        raise RuntimeError(f"instalador ausente ou vazio: {installer_path}")

    tamanho = installer_path.stat().st_size
    bm_info = None
    if blockmap_path is not None:
        bm_info = validar_blockmap(blockmap_path, tamanho)

    release_date: str | None = None
    if latest_yml_path.is_file():
        try:
            anterior = parsear_latest_yml(latest_yml_path.read_text(encoding="utf-8"))
            anterior_data = str(anterior.get("releaseDate") or "").strip()
            if anterior_data:
                release_date = anterior_data
        except Exception:
            release_date = None

    conteudo, meta = gerar_latest_yml(
        versao=versao,
        installer_path=installer_path,
        nome_arquivo=nome_arquivo,
        release_date=release_date,
    )
    latest_yml_path.parent.mkdir(parents=True, exist_ok=True)
    latest_yml_path.write_text(conteudo, encoding="utf-8")
    if bm_info is not None:
        meta["blockmap"] = bm_info
    return meta


def conferir_saida(pasta: Path, versao: str, assinado: bool) -> dict[str, object]:
    """Confere exatamente os 3 artefatos finais e a coerencia entre .exe, .blockmap e latest.yml."""
    if not pasta.is_dir():
        raise FileNotFoundError(f"pasta de saida nao encontrada: {pasta}")
    versao = versao.strip()
    if not versao:
        raise ValueError("versao vazia")

    nomes_esperados = {NOME_INSTALADOR_PADRAO, NOME_BLOCKMAP_PADRAO, NOME_LATEST_YML}
    entradas = sorted(pasta.iterdir(), key=lambda p: p.name.lower())

    sobras_unsigned = [p.name for p in entradas if "-unsigned" in p.name.lower()]
    if assinado and sobras_unsigned:
        raise RuntimeError(
            f"artefato -unsigned proibido em build assinado: {', '.join(sobras_unsigned)}"
        )

    extras = [p.name for p in entradas if p.name not in nomes_esperados or not p.is_file()]
    if extras:
        raise RuntimeError(
            f"arquivos inesperados em {pasta} (esperados apenas {', '.join(sorted(nomes_esperados))}): "
            f"{', '.join(extras)}"
        )

    installer = pasta / NOME_INSTALADOR_PADRAO
    blockmap = pasta / NOME_BLOCKMAP_PADRAO
    latest_yml = pasta / NOME_LATEST_YML
    for arq in (installer, blockmap, latest_yml):
        if not arq.is_file() or arq.stat().st_size <= 0:
            raise RuntimeError(f"artefato esperado ausente ou vazio: {arq}")

    tamanho_real = installer.stat().st_size
    if assinado and not _tem_assinatura_pe(installer):
        raise RuntimeError(
            f"instalador sem Security Directory (assinatura Authenticode ausente): {installer}"
        )
    sha512_real = sha512_base64_arquivo(installer)
    bm_info = validar_blockmap(blockmap, tamanho_real)

    meta = parsear_latest_yml(latest_yml.read_text(encoding="utf-8"))
    if meta["version"] != versao:
        raise RuntimeError(
            f"version em latest.yml ({meta['version']!r}) diverge da esperada ({versao!r})"
        )
    if meta["path"] != NOME_INSTALADOR_PADRAO:
        raise RuntimeError(
            f"path em latest.yml ({meta['path']!r}) diverge de {NOME_INSTALADOR_PADRAO!r}"
        )
    if meta["sha512"] != sha512_real:
        raise RuntimeError(
            f"sha512 (topo) em latest.yml diverge do {NOME_INSTALADOR_PADRAO} real"
        )
    files_list = meta["files"]
    if not isinstance(files_list, list) or len(files_list) != 1:
        raise RuntimeError(f"files em latest.yml deve conter exatamente 1 entrada, obtido: {files_list!r}")
    f0 = files_list[0]
    if f0.get("url") != NOME_INSTALADOR_PADRAO:
        raise RuntimeError(f"files[0].url em latest.yml ({f0.get('url')!r}) diverge de {NOME_INSTALADOR_PADRAO!r}")
    if f0.get("sha512") != sha512_real:
        raise RuntimeError(f"files[0].sha512 em latest.yml diverge do {NOME_INSTALADOR_PADRAO} real")
    if f0.get("size") != tamanho_real:
        raise RuntimeError(
            f"files[0].size em latest.yml ({f0.get('size')}) diverge do tamanho real ({tamanho_real})"
        )

    return {
        "versao": versao,
        "installer": str(installer),
        "size": tamanho_real,
        "sha512": sha512_real,
        "blockmap": bm_info,
    }


def _parse_bool(valor: str) -> bool:
    baixo = valor.strip().lower()
    if baixo in {"true", "1", "sim", "yes"}:
        return True
    if baixo in {"false", "0", "nao", "no"}:
        return False
    raise argparse.ArgumentTypeError(f"booleano invalido: {valor!r}")


def _ler_lista_arquivos(caminho: Path) -> list[Path]:
    if not caminho.is_file():
        raise FileNotFoundError(f"arquivo de lista nao encontrado: {caminho}")
    return [
        Path(linha.strip())
        for linha in caminho.read_text(encoding="utf-8").splitlines()
        if linha.strip()
    ]


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Selecao, verificacao e metadados de assinatura Windows (Infinity Desktop)."
    )
    sub = parser.add_subparsers(dest="comando", required=True)

    p_listar = sub.add_parser("listar", help="Separa PE internos sem assinatura de terceiros ja assinados.")
    p_listar.add_argument("--pasta", required=True, type=Path)
    p_listar.add_argument("--extra", action="append", type=Path, default=[])
    p_listar.add_argument("--saida-lista", type=Path, default=None)
    p_listar.add_argument("--saida-preservados", type=Path, default=None)

    p_ver = sub.add_parser("verificar", help="Valida assinatura (/pa /tw) e timestamp RFC 3161.")
    p_ver.add_argument("--arquivos", nargs="*", type=Path, default=[])
    p_ver.add_argument("--lista", type=Path, default=None)
    p_ver.add_argument("--editor", default=None, help="Trecho obrigatorio do campo Issued to.")
    p_ver.add_argument("--signtool", default=None)
    p_ver.add_argument(
        "--sem-timestamp",
        action="store_true",
        help="Nao exigir timestamp RFC 3161 (uso para DLLs terceiras ja assinadas ou teste local).",
    )
    p_ver.add_argument(
        "--qualquer-algoritmo",
        action="store_true",
        help="Nao exigir sha256 (uso apenas ao validar DLLs terceiras pre-assinadas).",
    )

    p_yml = sub.add_parser("atualizar-latest-yml", help="Recalcula latest.yml apos assinar o instalador.")
    p_yml.add_argument("--installer", required=True, type=Path)
    p_yml.add_argument("--latest-yml", required=True, type=Path)
    p_yml.add_argument("--versao", required=True)
    p_yml.add_argument("--blockmap", type=Path, default=None)

    p_saida = sub.add_parser("conferir-saida", help="Confere artefatos finais, blockmap e latest.yml.")
    p_saida.add_argument("--pasta", required=True, type=Path)
    p_saida.add_argument("--versao", required=True)
    p_saida.add_argument("--assinado", required=True, type=_parse_bool)

    args = parser.parse_args(argv)

    try:
        if args.comando == "listar":
            para_assinar, preservados = listar_alvos_unpacked(args.pasta, extras=args.extra)
            if args.saida_lista:
                args.saida_lista.parent.mkdir(parents=True, exist_ok=True)
                args.saida_lista.write_text(
                    "\n".join(str(p) for p in para_assinar) + ("\n" if para_assinar else ""),
                    encoding="utf-8",
                )
            if args.saida_preservados:
                args.saida_preservados.parent.mkdir(parents=True, exist_ok=True)
                args.saida_preservados.write_text(
                    "\n".join(str(p) for p in preservados) + ("\n" if preservados else ""),
                    encoding="utf-8",
                )
            for p in para_assinar:
                print(p)
            return 0

        if args.comando == "verificar":
            alvos: list[Path] = []
            if args.lista:
                alvos.extend(_ler_lista_arquivos(args.lista))
            alvos.extend(args.arquivos)
            signtool = encontrar_signtool(args.signtool)
            resultados = verificar_varios(
                alvos,
                signtool=signtool,
                editor_esperado=args.editor,
                exigir_timestamp=not args.sem_timestamp,
                algoritmo_esperado=None if args.qualquer_algoritmo else "sha256",
            )
            for item in resultados:
                print(
                    f"OK {item['arquivo']} | alg={item['algoritmo_hash']} | sha256={item['sha256']} | "
                    f"editor={item['editor']} | ts={item['timestamp']} ({item['timestamper']})"
                )
            detalhe_ts = "sem timestamp (--sem-timestamp)" if args.sem_timestamp else "+ timestamp RFC 3161"
            alg_txt = "qualquer hash" if args.qualquer_algoritmo else "SHA-256"
            print(f"VERIFICADO: {len(resultados)} arquivo(s) com Authenticode /pa {alg_txt} {detalhe_ts}.")
            return 0

        if args.comando == "atualizar-latest-yml":
            meta = atualizar_latest_yml(
                installer_path=args.installer,
                latest_yml_path=args.latest_yml,
                versao=args.versao,
                blockmap_path=args.blockmap,
            )
            print(
                f"OK latest.yml atualizado | version={meta['version']} | size={meta['size']} | "
                f"sha512={meta['sha512']}"
            )
            return 0

        if args.comando == "conferir-saida":
            resumo = conferir_saida(args.pasta, args.versao, args.assinado)
            bm = resumo["blockmap"]
            print(
                f"OK saida conferida | version={resumo['versao']} | size={resumo['size']} B | "
                f"blocos={bm['blocos']} | sha512={resumo['sha512']}"
            )
            return 0
    except Exception as exc:
        print(f"ERRO: {exc}", file=sys.stderr)
        return 1

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
