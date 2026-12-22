#!/usr/bin/env python3
"""Testes unitarios para scripts/windows/assinatura.py (Card Infinity Plan #54341)."""

from __future__ import annotations

import base64
import gzip
import hashlib
import json
import os
import stat
import struct
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import assinatura  # noqa: E402


SAIDA_SIGNTOOL_OK = textwrap.dedent(
    """\
    Verifying: Infinity-Setup.exe

    Signature Index: 0 (Primary Signature)
    Hash of file (sha256): 1234567890ABCDEF

    Signing Certificate Chain:
        Issued to: Certum Trusted Network CA 2
        Issued to: Certum Code Signing 2021 CA
        Issued to: VOXCITY TECNOLOGIA LTDA
        Expires:   Sat Dec 18 23:59:59 2027

    The signature is timestamped: Mon Dec 21 23:10:00 2026
    Timestamp Verified by:
        Issued to: Certum Trusted Network CA 2
        Issued to: Certum Timestamping 2021 CA
        Issued to: Certum Timestamp 2026

    Successfully verified: Infinity-Setup.exe

    Number of files successfully Verified: 1
    Number of warnings: 0
    Number of errors: 0
    """
)

SAIDA_SIGNTOOL_MICROSOFT_SEM_TS = textwrap.dedent(
    """\
    Verifying: d3dcompiler_47.dll

    Signature Index: 0 (Primary Signature)
    Hash of file (sha256): ABCDEF0123456789

    Signing Certificate Chain:
        Issued to: Microsoft Root Certificate Authority 2010
        Issued to: Microsoft Windows Production PCA 2011
        Issued to: Microsoft Windows

    Successfully verified: d3dcompiler_47.dll

    Number of files successfully Verified: 1
    Number of warnings: 0
    Number of errors: 0
    """
)


def _criar_pe_stub(
    caminho: Path,
    *,
    pe64: bool = True,
    cert_offset: int = 0,
    cert_size: int = 0,
) -> None:
    """Cria um binario PE minimo valido (PE32 ou PE32+) com ou sem Security Directory."""
    e_lfanew = 0x80
    buf = bytearray(e_lfanew + 256)
    buf[0:2] = b"MZ"
    struct.pack_into("<I", buf, 0x3C, e_lfanew)
    buf[e_lfanew : e_lfanew + 4] = b"PE\x00\x00"
    if pe64:
        struct.pack_into("<H", buf, e_lfanew + 24, 0x20B)
        struct.pack_into("<I", buf, e_lfanew + 24 + 108, 16)
        dd_off = e_lfanew + 24 + 112
    else:
        struct.pack_into("<H", buf, e_lfanew + 24, 0x10B)
        struct.pack_into("<I", buf, e_lfanew + 24 + 92, 16)
        dd_off = e_lfanew + 24 + 96
    struct.pack_into("<II", buf, dd_off + 4 * 8, cert_offset, cert_size)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    caminho.write_bytes(bytes(buf))


def _criar_signtool_falso(pasta: Path, rc: int, saida: str) -> tuple[Path, Path]:
    """Cria um signtool falso executavel no Linux/macOS e no Windows (.cmd) registrando argv."""
    registro_argv = pasta / "signtool-argv.json"
    script_py = pasta / "signtool-fake.py"
    script_py.write_text(
        f"#!{sys.executable}\n"
        "import json, pathlib, sys\n"
        f"pathlib.Path({str(registro_argv)!r}).write_text(json.dumps(sys.argv[1:]), encoding='utf-8')\n"
        f"print({saida!r})\n"
        f"sys.exit({rc})\n",
        encoding="utf-8",
    )
    if os.name == "nt":
        wrapper = pasta / "signtool-fake.cmd"
        wrapper.write_text(
            f'@echo off\r\n"{sys.executable}" "{script_py}" %*\r\n',
            encoding="utf-8",
        )
        return wrapper, registro_argv

    script_py.chmod(script_py.stat().st_mode | stat.S_IEXEC)
    return script_py, registro_argv


def _criar_blockmap_valido(destino: Path, sizes: list[int]) -> None:
    payload = {
        "version": "2",
        "files": [
            {
                "name": "file",
                "offset": 0,
                "sizes": sizes,
                "checksums": [f"checksum-{i}" for i in range(len(sizes))],
            }
        ],
    }
    destino.write_bytes(gzip.compress(json.dumps(payload).encode("utf-8")))


class TestInspecaoPE(unittest.TestCase):
    def test_detecta_pe64_e_pe32_com_e_sem_assinatura(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            raiz = Path(tmp)
            sem_ass = raiz / "sem.exe"
            com_ass = raiz / "com.dll"
            pe32_com = raiz / "pe32.dll"
            _criar_pe_stub(sem_ass, pe64=True, cert_offset=0, cert_size=0)
            _criar_pe_stub(com_ass, pe64=True, cert_offset=4096, cert_size=10696)
            _criar_pe_stub(pe32_com, pe64=False, cert_offset=2048, cert_size=5120)

            self.assertEqual(assinatura.inspecionar_pe_assinatura(sem_ass), (0, 0))
            self.assertEqual(assinatura.inspecionar_pe_assinatura(com_ass), (4096, 10696))
            self.assertEqual(assinatura.inspecionar_pe_assinatura(pe32_com), (2048, 5120))

    def test_rejeita_arquivo_nao_pe(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            lixo = Path(tmp) / "lixo.dll"
            lixo.write_bytes(b"nao e um PE" * 20)
            with self.assertRaises(ValueError):
                assinatura.inspecionar_pe_assinatura(lixo)


class TestListarAlvosUnpacked(unittest.TestCase):
    def _montar_win_unpacked(self, raiz: Path) -> tuple[Path, Path]:
        unpacked = raiz / "win-unpacked"
        for rel in (
            "Infinity.exe",
            "resources/elevate.exe",
            "dxcompiler.dll",
            "electron_wer.dll",
            "ffmpeg.dll",
            "vk_swiftshader.dll",
            "vulkan-1.dll",
        ):
            _criar_pe_stub(unpacked / rel, cert_offset=0, cert_size=0)
        _criar_pe_stub(unpacked / "d3dcompiler_47.dll", cert_offset=4743168, cert_size=10696)
        (unpacked / "resources" / "app.asar").write_bytes(b"asar-stub")

        uninstaller = raiz / "uninstaller" / "Uninstall-Infinity.exe"
        _criar_pe_stub(uninstaller, cert_offset=0, cert_size=0)
        return unpacked, uninstaller

    def test_separa_unsigned_de_terceiro_pre_assinado_e_inclui_extra(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            unpacked, uninstaller = self._montar_win_unpacked(Path(tmp))
            para_assinar, preservados = assinatura.listar_alvos_unpacked(unpacked, extras=[uninstaller])

            nomes_assinar = [p.name for p in para_assinar]
            nomes_preservados = [p.name for p in preservados]

            self.assertIn("Infinity.exe", nomes_assinar)
            self.assertIn("elevate.exe", nomes_assinar)
            self.assertIn("Uninstall-Infinity.exe", nomes_assinar)
            self.assertIn("ffmpeg.dll", nomes_assinar)
            self.assertNotIn("d3dcompiler_47.dll", nomes_assinar)
            self.assertEqual(nomes_preservados, ["d3dcompiler_47.dll"])

    def test_falha_se_binario_obrigatorio_ausente_ou_ja_assinado(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            raiz = Path(tmp)
            unpacked = raiz / "win-unpacked"
            _criar_pe_stub(unpacked / "Infinity.exe")
            with self.assertRaises(FileNotFoundError):
                assinatura.listar_alvos_unpacked(unpacked)

            _criar_pe_stub(unpacked / "resources/elevate.exe")
            # Regrava Infinity.exe como se ja viesse assinado: deve falhar
            _criar_pe_stub(unpacked / "Infinity.exe", cert_offset=1024, cert_size=4096)
            with self.assertRaises(RuntimeError) as ctx:
                assinatura.listar_alvos_unpacked(unpacked)
            self.assertIn("ja veio assinado", str(ctx.exception))

    def test_cli_listar_grava_listas_separadas(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            raiz = Path(tmp)
            unpacked, uninstaller = self._montar_win_unpacked(raiz)
            lista = raiz / "out" / "assinar.txt"
            pres = raiz / "out" / "preservados.txt"

            rc = assinatura.main(
                [
                    "listar",
                    "--pasta",
                    str(unpacked),
                    "--extra",
                    str(uninstaller),
                    "--saida-lista",
                    str(lista),
                    "--saida-preservados",
                    str(pres),
                ]
            )
            self.assertEqual(rc, 0)
            self.assertEqual(len(lista.read_text(encoding="utf-8").splitlines()), 8)
            self.assertEqual(len(pres.read_text(encoding="utf-8").splitlines()), 1)


class TestVerificacaoSigntool(unittest.TestCase):
    def test_verifica_ok_com_timestamp_e_editor(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            raiz = Path(tmp)
            exe = raiz / "Infinity-Setup.exe"
            exe.write_bytes(b"MZ-signed")
            fake, argv_file = _criar_signtool_falso(raiz, rc=0, saida=SAIDA_SIGNTOOL_OK)

            res = assinatura.verificar_arquivo(
                exe,
                signtool=str(fake),
                editor_esperado="Voxcity",
                exigir_timestamp=True,
            )
            self.assertEqual(res["editor"], "VOXCITY TECNOLOGIA LTDA")
            self.assertEqual(res["algoritmo_hash"], "sha256")
            self.assertEqual(res["timestamper"], "Certum Timestamp 2026")
            argv = json.loads(argv_file.read_text(encoding="utf-8"))
            self.assertEqual(argv[:4], ["verify", "/pa", "/tw", "/v"])

    def test_rejeita_editor_divergente_sha1_sem_timestamp_e_rc_erro(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            raiz = Path(tmp)
            exe = raiz / "Infinity-Setup.exe"
            exe.write_bytes(b"MZ-signed")

            fake_ok, _ = _criar_signtool_falso(raiz, rc=0, saida=SAIDA_SIGNTOOL_OK)
            with self.assertRaises(RuntimeError) as ctx:
                assinatura.verificar_arquivo(exe, signtool=str(fake_ok), editor_esperado="OutraEmpresa")
            self.assertIn("editor inesperado", str(ctx.exception))

            fake_sha1, _ = _criar_signtool_falso(
                raiz, rc=0, saida=SAIDA_SIGNTOOL_OK.replace("(sha256)", "(sha1)")
            )
            with self.assertRaises(RuntimeError) as ctx_sha1:
                assinatura.verificar_arquivo(exe, signtool=str(fake_sha1), editor_esperado="Voxcity")
            self.assertIn("algoritmo de hash inesperado", str(ctx_sha1.exception))

            fake_sem_ts, _ = _criar_signtool_falso(raiz, rc=0, saida=SAIDA_SIGNTOOL_MICROSOFT_SEM_TS)
            with self.assertRaises(RuntimeError) as ctx_ts:
                assinatura.verificar_arquivo(exe, signtool=str(fake_sem_ts), exigir_timestamp=True)
            self.assertIn("sem timestamp", str(ctx_ts.exception))

            # DLL terceira sem exigir timestamp nem editor Voxcity deve passar
            ok_ms = assinatura.verificar_arquivo(
                exe,
                signtool=str(fake_sem_ts),
                editor_esperado=None,
                exigir_timestamp=False,
                algoritmo_esperado=None,
            )
            self.assertEqual(ok_ms["editor"], "Microsoft Windows")

            fake_err, _ = _criar_signtool_falso(raiz, rc=1, saida="SignTool Error: No signature found.")
            with self.assertRaises(RuntimeError) as ctx_err:
                assinatura.verificar_arquivo(exe, signtool=str(fake_err))
            self.assertIn("rc=1", str(ctx_err.exception))

    def test_cross_certificate_chain_nao_sobrescreve_editor(self) -> None:
        saida = (
            SAIDA_SIGNTOOL_OK
            + "\nCross Certificate Chain:\n    Issued to: Microsoft Code Verification Root\n"
        )
        meta = assinatura.extrair_metadados_signtool(saida)
        self.assertEqual(meta["editor"], "VOXCITY TECNOLOGIA LTDA")
        self.assertEqual(meta["timestamper"], "Certum Timestamp 2026")

    def test_encontrar_signtool_explicito_e_env(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            raiz = Path(tmp)
            binario = raiz / "signtool.exe"
            binario.write_bytes(b"MZ")
            self.assertEqual(assinatura.encontrar_signtool(str(binario)), str(binario))
            with mock.patch.dict(os.environ, {"SIGNTOOL_PATH": str(binario)}, clear=False):
                self.assertEqual(assinatura.encontrar_signtool(), str(binario))


class TestLatestYmlEBlockmap(unittest.TestCase):
    def test_atualizar_latest_yml_e_conferir_saida_com_sucesso(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            pasta = Path(tmp)
            installer = pasta / "Infinity-Setup.exe"
            _criar_pe_stub(installer, pe64=True, cert_offset=512, cert_size=4096)
            conteudo_exe = installer.read_bytes()
            blockmap = pasta / "Infinity-Setup.exe.blockmap"
            _criar_blockmap_valido(blockmap, [128, len(conteudo_exe) - 128])
            latest_yml = pasta / "latest.yml"
            latest_yml.write_text(
                "version: 1.2.0\nreleaseDate: '2026-12-21T23:50:00.000Z'\n",
                encoding="utf-8",
            )

            meta = assinatura.atualizar_latest_yml(
                installer_path=installer,
                latest_yml_path=latest_yml,
                versao="1.2.0",
                blockmap_path=blockmap,
            )
            esperado_sha512 = base64.b64encode(hashlib.sha512(conteudo_exe).digest()).decode("ascii")
            self.assertEqual(meta["sha512"], esperado_sha512)
            self.assertEqual(meta["size"], len(conteudo_exe))
            self.assertEqual(meta["releaseDate"], "2026-12-21T23:50:00.000Z")

            resumo = assinatura.conferir_saida(pasta, versao="1.2.0", assinado=True)
            self.assertEqual(resumo["size"], len(conteudo_exe))
            self.assertEqual(resumo["sha512"], esperado_sha512)

    def test_conferir_saida_rejeita_instalador_sem_assinatura_pe_quando_assinado_true(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            pasta = Path(tmp)
            installer = pasta / "Infinity-Setup.exe"
            _criar_pe_stub(installer, pe64=True, cert_offset=0, cert_size=0)
            blockmap = pasta / "Infinity-Setup.exe.blockmap"
            _criar_blockmap_valido(blockmap, [installer.stat().st_size])
            latest_yml = pasta / "latest.yml"
            assinatura.atualizar_latest_yml(installer, latest_yml, "1.2.0", blockmap)

            # assinado=False aceita PE sem Security Directory
            assinatura.conferir_saida(pasta, versao="1.2.0", assinado=False)
            # assinado=True deve recusar PE sem Security Directory
            with self.assertRaises(RuntimeError) as ctx:
                assinatura.conferir_saida(pasta, versao="1.2.0", assinado=True)
            self.assertIn("Security Directory", str(ctx.exception))

    def test_validar_blockmap_rejeita_chave_hashes_errada(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            bm = Path(tmp) / "errado.blockmap"
            payload = {
                "version": "2",
                "files": [{"name": "file", "offset": 0, "sizes": [100], "hashes": ["abc"]}],
            }
            bm.write_bytes(gzip.compress(json.dumps(payload).encode("utf-8")))
            with self.assertRaises(RuntimeError) as ctx:
                assinatura.validar_blockmap(bm, 100)
            self.assertIn("checksums", str(ctx.exception))

    def test_conferir_saida_rejeita_divergencias_e_extras(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            pasta = Path(tmp)
            installer = pasta / "Infinity-Setup.exe"
            _criar_pe_stub(installer, pe64=True, cert_offset=512, cert_size=4096)
            conteudo_exe = installer.read_bytes()
            blockmap = pasta / "Infinity-Setup.exe.blockmap"
            _criar_blockmap_valido(blockmap, [128, len(conteudo_exe) - 128])
            latest_yml = pasta / "latest.yml"
            assinatura.atualizar_latest_yml(installer, latest_yml, "1.2.0", blockmap)

            # Arquivo extra proibido
            extra = pasta / "sobra.tmp"
            extra.write_bytes(b"1")
            with self.assertRaises(RuntimeError) as ctx_extra:
                assinatura.conferir_saida(pasta, "1.2.0", assinado=True)
            self.assertIn("inesperados", str(ctx_extra.exception))
            extra.unlink()

            # Artefato -unsigned proibido em build assinado
            uns = pasta / "Infinity-Setup-unsigned.exe"
            uns.write_bytes(b"MZ")
            with self.assertRaises(RuntimeError) as ctx_uns:
                assinatura.conferir_saida(pasta, "1.2.0", assinado=True)
            self.assertIn("-unsigned", str(ctx_uns.exception))
            uns.unlink()

            # Versao divergente
            with self.assertRaises(RuntimeError) as ctx_ver:
                assinatura.conferir_saida(pasta, "1.2.1", assinado=True)
            self.assertIn("version em latest.yml", str(ctx_ver.exception))

            # Blockmap com soma de blocos errada
            _criar_blockmap_valido(blockmap, [100, 50])
            with self.assertRaises(RuntimeError) as ctx_bm:
                assinatura.conferir_saida(pasta, "1.2.0", assinado=True)
            self.assertIn("soma dos blocos", str(ctx_bm.exception))

            # Restaura blockmap mas altera bytes finais do PE (quebra sha512 mantendo Security Directory)
            _criar_blockmap_valido(blockmap, [128, len(conteudo_exe) - 128])
            alterado = bytearray(conteudo_exe)
            alterado[-1] ^= 0xFF
            installer.write_bytes(bytes(alterado))
            with self.assertRaises(RuntimeError) as ctx_hash:
                assinatura.conferir_saida(pasta, "1.2.0", assinado=True)
            self.assertIn("sha512", str(ctx_hash.exception))


if __name__ == "__main__":
    unittest.main()
