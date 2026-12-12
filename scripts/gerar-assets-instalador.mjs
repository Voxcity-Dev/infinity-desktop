/**
 * Gera os assets oficiais do instalador e do app Infinity Desktop:
 *  - resources/icon.png (512×512, ∞ oficial do InfinitoDaMarca em #9ac31c sobre #080c16)
 *  - src/renderer/public/icon.png (cópia para a página "sem conexão")
 *  - resources/installer-vitrine.bmp (840×680 BMP 24-bit = 2× de 420×340,
 *    "Vitrine em dois níveis · Faixa limpa + assinatura central")
 *
 * Artboard: https://infinity-vox.voxcity.com.br/artboard/t/6d65e9b8e7ba24d68153dad94f669624/b/wizard-instalacao-desktop/
 *   · envio 09/12 10:07 · "Qual ícone o instalador e o app desktop usam?" → "2 · ∞ oficial em Vox Midnight"
 *   · envio 09/12 10:14 · "Como fechar a faixa inferior da Vitrine em dois níveis?" → "2 · Faixa limpa + assinatura central"
 */
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')
const require = createRequire(import.meta.url)
const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'))
const VERSAO = `v${pkg.version}`

// Localiza Playwright instalado no workspace (ou no repo local)
function carregarPlaywright() {
  const candidatos = [
    'playwright',
    resolve(ROOT, '../infinity-frontend/node_modules/playwright'),
    resolve(ROOT, '../../infinity-frontend/node_modules/playwright'),
    '/home/felipe/dev/INFINITY/infinity-frontend/node_modules/playwright',
  ]
  for (const caminho of candidatos) {
    try {
      return require(caminho)
    } catch {
      // tenta próximo
    }
  }
  throw new Error('Playwright não encontrado para renderizar os assets do instalador.')
}

// Geometria oficial da marca (infinito-da-marca.tsx e marcas/vox.tsx)
const CAMINHO_INFINITO =
  'M4 6c0-2.2 1.8-4 4-4 1.5 0 2.8.8 3.5 2L12 5l.5-1C13.2 2.8 14.5 2 16 2c2.2 0 4 1.8 4 4s-1.8 4-4 4c-1.5 0-2.8-.8-3.5-2L12 7l-.5 1C10.8 9.2 9.5 10 8 10 5.8 10 4 8.2 4 6z'

const VOX_VERDE_PATH =
  'M262 5L342 5L342 6L337 11L337 13L334 15L334 17L331 19L331 21L328 23L328 25L325 27L325 29L322 31L322 33L319 35L319 37L316 39L316 41L313 43L313 45L310 47L310 49L307 51L307 53L304 55L304 57L301 59L301 61L298 63L298 65L295 67L295 69L292 71L292 73L289 75L289 77L286 79L286 81L283 83L283 85L280 87L280 89L277 91L277 93L274 95L274 97L271 99L271 101L268 103L266 108L263 110L263 112L260 114L260 116L257 118L257 120L254 122L254 124L251 126L251 128L248 130L248 132L245 134L245 136L242 138L242 140L239 142L239 144L236 146L236 148L233 150L233 152L230 154L230 156L227 158L227 160L224 162L224 164L221 166L221 168L218 170L218 172L215 174L215 176L212 178L212 180L209 182L206 188L203 190L203 192L200 194L200 196L197 198L194 204L190 207L189 204L186 202L186 200L183 198L183 196L180 194L180 192L177 190L177 188L174 186L174 184L171 182L171 180L168 178L168 176L165 174L165 172L162 170L162 168L159 166L157 161L154 159L154 157L145 147L145 144L150 139L150 137L153 135L153 133L156 131L156 129L159 127L159 125L162 123L162 121L165 119L165 117L168 115L168 113L171 111L171 109L174 107L174 105L177 103L177 101L180 99L180 97L183 95L183 93L186 91L186 89L189 87L189 85L192 83L192 81L195 79L197 74L200 72L200 70L203 68L203 66L206 64L206 62L209 60L209 58L212 56L212 54L215 52L215 50L218 48L218 46L221 44L221 42L224 40L224 38L227 36L227 34L230 32L230 30L233 28L233 26L236 24L239 18L243 14L245 14L247 11L255 7L262 6ZM1 121L94 121L94 123L103 133L105 138L111 144L111 148L108 150L108 152L105 154L105 156L102 158L100 163L97 165L97 167L94 169L94 171L91 173L91 175L85 182L83 186L80 188L80 190L77 192L75 197L72 199L72 201L69 203L69 205L65 208L65 206L62 204L62 202L59 200L59 198L56 196L56 194L53 192L53 190L50 188L50 186L47 184L47 182L44 180L44 178L41 176L41 174L38 172L38 170L35 168L35 166L32 164L32 162L29 160L29 158L26 156L26 154L23 152L23 150L20 148L20 146L17 144L17 142L14 140L14 138L11 136L11 134L8 132L8 130L5 128L5 126L2 124ZM127 168L131 170L131 172L134 174L134 176L137 178L137 180L140 182L142 187L145 189L145 191L148 193L148 195L151 197L153 202L156 204L156 206L159 208L159 210L162 212L164 217L167 219L167 221L170 223L170 225L174 229L173 232L167 238L165 243L162 245L162 247L159 249L159 251L156 253L156 255L153 257L153 259L150 261L150 263L147 265L147 267L144 269L144 271L141 273L141 275L138 277L138 279L136 280L136 282L133 284L133 286L130 288L129 291L127 291L127 289L121 283L119 278L116 276L116 274L113 272L113 270L110 268L110 266L107 264L107 262L104 260L104 258L101 256L101 254L98 252L98 250L95 248L95 246L92 244L92 242L89 240L87 235L82 230L87 224L87 222L90 220L90 218L93 216L93 214L96 212L96 210L99 208L101 203L104 201L104 199L107 197L107 195L110 193L110 191L113 189L115 184L118 182L118 180L127 170Z'

const VOX_LETRAS_PATH =
  'M1009 0L1065 0L1065 2L1062 4L1062 6L1059 8L1059 10L1056 12L1056 14L1053 16L1053 18L1050 20L1050 22L1047 24L1047 26L1044 28L1044 30L1041 32L1041 34L1038 36L1038 38L1035 40L1035 42L1032 44L1032 46L1029 48L1029 50L1026 52L1026 54L1023 56L1023 58L1020 60L1020 62L1017 64L1017 66L1014 68L1014 70L1011 72L1011 74L1008 76L1008 78L1005 80L1005 82L1002 84L1002 86L999 88L999 90L996 92L996 94L993 96L993 98L990 100L990 102L987 104L987 106L984 108L984 110L981 112L981 114L978 116L978 118L975 120L975 122L972 124L972 126L969 128L969 130L966 132L966 134L957 144L957 146L955 147L955 150L958 152L960 157L963 159L963 161L966 163L966 165L969 167L969 169L972 171L975 177L979 180L979 182L982 184L982 186L985 188L985 190L988 192L988 194L991 196L991 198L994 200L994 202L997 204L997 206L1000 208L1000 210L1003 212L1003 214L1006 216L1006 218L1009 220L1009 222L1012 224L1014 229L1017 231L1017 233L1020 235L1020 237L1023 239L1023 241L1025 242L1027 246L964 246L964 245L961 245L958 242L958 240L955 238L955 236L952 234L952 232L949 230L949 228L946 226L946 224L943 222L943 220L940 218L940 216L936 213L936 211L930 205L930 203L927 201L927 199L924 197L924 195L921 193L920 196L917 198L917 200L914 202L914 204L911 206L911 208L908 210L908 212L905 214L905 216L902 218L902 220L899 222L899 224L896 226L896 228L893 230L893 232L890 234L890 236L887 238L887 240L884 242L884 244L881 246L881 248L878 250L878 252L875 254L875 256L871 259L871 261L868 263L868 265L865 267L865 269L862 271L862 273L859 275L859 277L856 279L856 281L853 283L853 285L844 295L841 301L834 308L832 308L831 310L823 314L819 314L819 315L759 316L759 314L762 312L762 310L765 308L765 306L768 304L768 302L771 300L771 298L774 296L774 294L777 292L777 290L780 288L780 286L783 284L783 282L786 280L786 278L789 276L789 274L792 272L792 270L795 268L795 266L804 256L806 251L809 249L809 247L812 245L812 243L815 241L815 239L818 237L818 235L821 233L821 231L824 229L824 227L827 225L827 223L830 221L830 219L833 217L833 215L836 213L836 211L839 209L839 207L842 205L842 203L845 201L845 199L848 197L848 195L851 193L851 191L854 189L854 187L857 185L857 183L860 181L860 179L863 177L863 175L866 173L866 171L869 168L869 166L867 165L867 163L865 162L861 154L858 152L856 147L850 141L848 136L842 130L840 125L837 123L835 118L832 116L832 114L829 112L829 110L827 109L827 107L824 105L824 103L822 102L820 98L883 98L888 104L888 106L890 107L890 109L892 110L892 112L895 114L899 122L902 124L904 120L907 118L907 116L910 114L910 112L913 110L913 108L917 105L917 103L923 97L923 95L926 93L926 91L929 89L929 87L932 85L932 83L935 81L935 79L938 77L938 75L941 73L941 71L944 69L944 67L947 65L947 63L950 61L950 59L954 56L954 54L957 52L957 50L960 48L960 46L969 36L969 34L972 32L972 30L975 28L975 26L978 24L978 22L981 20L981 18L984 16L984 14L993 6L1001 2L1009 1ZM62 35L151 35L173 65L170 67L168 72L165 74L165 76L162 78L162 80L153 90L153 92L148 97L148 99L145 101L145 103L136 113L134 118L128 124ZM530 79L582 79L582 80L577 85L577 87L574 89L574 91L571 93L569 98L566 100L566 102L557 112L555 117L552 119L552 121L543 131L541 136L538 138L538 140L529 150L527 155L524 157L524 159L521 161L521 163L518 165L518 167L512 173L510 178L507 180L507 182L504 184L504 186L501 188L501 190L495 196L493 201L490 203L490 205L487 207L487 209L484 211L484 213L481 215L481 217L478 219L478 221L475 223L475 225L472 227L472 229L469 231L467 236L464 238L464 240L461 242L461 244L458 247L394 247L360 201L356 197L356 195L353 193L353 191L350 189L350 187L345 182L345 180L342 178L342 176L339 174L339 172L336 170L336 168L331 163L331 161L328 159L328 157L325 155L325 153L320 148L320 146L383 146L384 149L387 151L387 153L390 155L390 157L393 159L393 161L396 163L398 168L401 170L401 172L404 174L404 176L413 186L415 191L418 193L418 195L421 197L421 199L426 204L429 201L429 199L432 197L434 192L437 190L437 188L440 186L442 181L445 179L445 177L448 175L450 170L456 164L458 159L464 153L466 148L472 142L474 137L480 131L482 126L488 120L490 115L496 109L498 104L507 94L507 92L512 87L517 85L518 83L526 81L526 80L530 80ZM625 98L761 98L761 99L771 100L771 101L780 103L788 107L789 109L794 111L796 114L798 114L808 124L808 126L811 128L811 130L813 131L814 135L816 136L818 140L818 143L822 151L823 160L824 160L824 184L823 184L823 189L822 189L819 202L815 210L811 214L811 216L798 230L796 230L794 233L792 233L791 235L789 235L788 237L780 241L767 244L767 245L761 245L761 246L625 246L625 245L612 243L610 241L607 241L597 236L592 231L590 231L578 219L578 217L573 212L567 200L564 186L563 186L562 166L563 166L563 158L564 158L567 144L573 132L575 131L575 129L590 113L592 113L594 110L596 110L597 108L607 103L620 100L620 99L625 99ZM640 145L631 147L628 150L626 150L621 155L616 165L617 182L619 186L621 187L621 189L629 196L634 197L634 198L639 198L639 199L747 199L753 198L759 195L760 193L762 193L767 187L767 185L769 184L769 181L771 178L771 166L770 166L769 160L767 159L765 154L759 149L753 146L748 146L748 145ZM250 170L254 172L254 174L257 176L257 178L260 180L260 182L263 184L263 186L272 196L274 201L277 203L277 205L280 207L280 209L283 211L283 213L286 215L286 217L289 219L289 221L292 223L292 225L295 227L295 229L304 239L306 244L309 246L309 248L318 258L318 259L275 259L229 259L228 256L225 254L225 252L222 250L222 248L219 246L219 244L215 241L215 239L212 237L212 235L207 230L208 226L211 224L211 222L214 220L214 218L217 216L217 214L220 212L220 210L223 208L223 206L226 204L226 202L229 200L229 198L232 196L232 194L235 192L235 190L238 188L238 186L241 184L241 182L244 180L244 178L247 176Z'

/** Converte um buffer RGBA (top-down) em entrada DIB 32-bit (BGRA + máscara AND) para arquivo .ico. */
function rgbaParaIcoDib32(rgba, tamanho) {
  const xorSize = tamanho * tamanho * 4
  const andRowStride = ((tamanho + 31) >> 5) * 4
  const andSize = andRowStride * tamanho
  const buf = Buffer.alloc(40 + xorSize + andSize)

  // BITMAPINFOHEADER (altura dobrada = XOR + AND no formato ICO)
  buf.writeUInt32LE(40, 0)
  buf.writeInt32LE(tamanho, 4)
  buf.writeInt32LE(tamanho * 2, 8)
  buf.writeUInt16LE(1, 12)
  buf.writeUInt16LE(32, 14) // 32-bit BGRA com canal alpha real
  buf.writeUInt32LE(0, 16) // BI_RGB
  buf.writeUInt32LE(xorSize + andSize, 20)

  // Pixels XOR (bottom-up, BGRA)
  for (let y = 0; y < tamanho; y++) {
    const dstRow = 40 + (tamanho - 1 - y) * tamanho * 4
    const srcRow = y * tamanho * 4
    for (let x = 0; x < tamanho; x++) {
      const s = srcRow + x * 4
      const d = dstRow + x * 4
      buf[d] = rgba[s + 2] // B
      buf[d + 1] = rgba[s + 1] // G
      buf[d + 2] = rgba[s] // R
      buf[d + 3] = rgba[s + 3] // A
    }
  }

  // Máscara AND (1 bit = transparente quando alpha === 0)
  const andBase = 40 + xorSize
  for (let y = 0; y < tamanho; y++) {
    const dstRow = andBase + (tamanho - 1 - y) * andRowStride
    const srcRow = y * tamanho * 4
    for (let x = 0; x < tamanho; x++) {
      if (rgba[srcRow + x * 4 + 3] === 0) {
        buf[dstRow + (x >> 3)] |= 0x80 >> (x & 7)
      }
    }
  }

  return buf
}

/** Empacota vários tamanhos [{ tamanho, dados }] num arquivo .ico válido do Windows. */
function empacotarIco(frames) {
  const headerSize = 6 + frames.length * 16
  let offset = headerSize
  const header = Buffer.alloc(headerSize)

  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type 1 = ICO
  header.writeUInt16LE(frames.length, 4)

  for (let i = 0; i < frames.length; i++) {
    const { tamanho, dados } = frames[i]
    const off = 6 + i * 16
    header[off] = tamanho >= 256 ? 0 : tamanho
    header[off + 1] = tamanho >= 256 ? 0 : tamanho
    header[off + 2] = 0
    header[off + 3] = 0
    header.writeUInt16LE(1, off + 4) // color planes
    header.writeUInt16LE(32, off + 6) // bits per pixel
    header.writeUInt32LE(dados.length, off + 8)
    header.writeUInt32LE(offset, off + 12)
    offset += dados.length
  }

  return Buffer.concat([header, ...frames.map((f) => f.dados)])
}

/** Converte um buffer RGBA (top-down) em arquivo BMP 24-bit (bottom-up, BI_RGB). */
function rgbaParaBmp24(rgba, largura, altura) {
  const rowStride = (largura * 3 + 3) & ~3
  const pixelSize = rowStride * altura
  const fileSize = 54 + pixelSize
  const buf = Buffer.alloc(fileSize)

  // BITMAPFILEHEADER (14 bytes)
  buf.write('BM', 0, 'ascii')
  buf.writeUInt32LE(fileSize, 2)
  buf.writeUInt32LE(0, 6)
  buf.writeUInt32LE(54, 10)

  // BITMAPINFOHEADER (40 bytes)
  buf.writeUInt32LE(40, 14)
  buf.writeInt32LE(largura, 18)
  buf.writeInt32LE(altura, 22) // positivo = bottom-up
  buf.writeUInt16LE(1, 26) // planes
  buf.writeUInt16LE(24, 28) // bpp
  buf.writeUInt32LE(0, 30) // BI_RGB
  buf.writeUInt32LE(pixelSize, 34)
  buf.writeInt32LE(3780, 38) // 96 DPI (~3780 px/m)
  buf.writeInt32LE(3780, 42)
  buf.writeUInt32LE(0, 46)
  buf.writeUInt32LE(0, 50)

  for (let y = 0; y < altura; y++) {
    const dstRow = 54 + (altura - 1 - y) * rowStride
    const srcRow = y * largura * 4
    for (let x = 0; x < largura; x++) {
      const s = srcRow + x * 4
      const d = dstRow + x * 3
      buf[d] = rgba[s + 2] // B
      buf[d + 1] = rgba[s + 1] // G
      buf[d + 2] = rgba[s] // R
    }
  }
  return buf
}

// HTML do ícone 512×512 (∞ oficial #9ac31c sobre quadrado arredondado Vox Midnight #080c16)
const htmlIcone = (tamanho = 512) => {
  // Traço levemente calibrado para ficar nítido e sem serrilhado em 16..256px
  const strokeWidth = tamanho <= 24 ? 2.65 : tamanho <= 48 ? 2.45 : 2.35
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; width: ${tamanho}px; height: ${tamanho}px; background: transparent; overflow: hidden; }
</style></head>
<body>
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${tamanho}" height="${tamanho}" shape-rendering="geometricPrecision">
    <rect x="0" y="0" width="512" height="512" rx="112" fill="#080c16"/>
    <g transform="translate(56, 156) scale(16.6667)">
      <path d="${CAMINHO_INFINITO}" fill="none" stroke="#9ac31c" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
  </svg>
</body>
</html>`
}

// HTML da Vitrine em dois níveis (420×340 lógicos renderizados a 2× = 840×680)
// Área reservada para controle nativo NSIS:
//  - Barra de progresso real: x=28..392, y=262..270 (sobre faixa sólida #111827)
const htmlVitrine = `<!doctype html>
<html>
<head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    width: 420px; height: 340px;
    overflow: hidden;
    background: #080c16;
    font-family: 'Segoe UI', 'Inter', system-ui, -apple-system, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .card {
    position: relative;
    width: 420px;
    height: 340px;
    display: flex;
    flex-direction: column;
    background: #080c16;
    box-shadow: inset 0 0 0 1px #28364e;
  }
  .top {
    position: relative;
    height: 218px;
    padding: 34px 32px 0;
    background:
      radial-gradient(240px 150px at 50% 34%, rgba(154, 195, 28, 0.26), transparent 72%),
      radial-gradient(rgba(148, 163, 184, 0.14) 1px, transparent 1.5px) 0 0 / 18px 18px,
      #080c16;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .halo {
    width: 84px;
    height: 84px;
    border-radius: 22px;
    background: linear-gradient(180deg, #131d31 0%, #090e1a 100%);
    border: 1px solid rgba(154, 195, 28, 0.5);
    box-shadow:
      0 14px 32px rgba(0, 0, 0, 0.55),
      0 0 32px rgba(154, 195, 28, 0.22),
      inset 0 1px 0 rgba(255, 255, 255, 0.12);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .title {
    margin: 14px 0 0;
    font-size: 25px;
    line-height: 1.15;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: #f8fafc;
  }
  .ver-pill {
    margin-top: 9px;
    padding: 0 12px;
    height: 24px;
    border-radius: 999px;
    background: rgba(154, 195, 28, 0.12);
    border: 1px solid rgba(154, 195, 28, 0.34);
    color: #9ac31c;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .dock {
    height: 122px;
    background: #111827;
    border-top: 1px solid #222f46;
    position: relative;
  }
  .status {
    position: absolute;
    left: 28px;
    right: 28px;
    top: 18px;
    font-size: 13px;
    line-height: 1.3;
    font-weight: 600;
    color: #e8edf5;
  }
  .sign {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 16px;
    display: flex;
    justify-content: center;
    opacity: 0.9;
  }
</style></head>
<body>
  <div class="card">
    <div class="top">
      <div class="halo">
        <svg viewBox="0 0 24 12" width="60" height="30" fill="none" stroke="#9ac31c" stroke-width="2.35" stroke-linecap="round" stroke-linejoin="round">
          <path d="${CAMINHO_INFINITO}"/>
        </svg>
      </div>
      <div class="title">Infinity</div>
      <div class="ver-pill">${VERSAO}</div>
    </div>
    <div class="dock">
      <div class="status">Instalando o aplicativo…</div>
      <div class="sign">
        <svg viewBox="0 0 1066 316" width="56" height="17">
          <path fill="#a5c73f" fill-rule="evenodd" d="${VOX_VERDE_PATH}"/>
          <path fill="#cbd5e1" fill-rule="evenodd" d="${VOX_LETRAS_PATH}"/>
        </svg>
      </div>
    </div>
  </div>
</body>
</html>`

const { chromium } = carregarPlaywright()
const browser = await chromium.launch()

try {
  // 1. Ícone oficial 512×512 PNG transparente
  const ctxIcon = await browser.newContext({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 })
  const pageIcon = await ctxIcon.newPage()
  await pageIcon.setContent(htmlIcone(512), { waitUntil: 'load' })
  const iconPath = resolve(ROOT, 'resources/icon.png')
  await pageIcon.screenshot({ path: iconPath, omitBackground: true })

  // 1b. Ícone Windows multi-resolução resources/icon.ico (16, 24, 32, 48, 64, 128 DIB 32-bit + 256 PNG)
  const tamanhosIco = [16, 24, 32, 48, 64, 128, 256]
  const framesIco = []
  for (const tam of tamanhosIco) {
    // Renderiza em 4× e reduz com filtro de alta qualidade no canvas para curvas 100% lisas
    const escala = tam <= 64 ? 4 : 2
    const ctxTam = await browser.newContext({ viewport: { width: tam, height: tam }, deviceScaleFactor: escala })
    const pageTam = await ctxTam.newPage()
    await pageTam.setContent(htmlIcone(tam), { waitUntil: 'load' })
    const pngHi = await pageTam.screenshot({ type: 'png', omitBackground: true })

    if (tam === 256) {
      // Frame 256px vai em PNG comprimido (padrão Vista/Win10/Win11)
      const png256B64 = await pageTam.evaluate(async ({ b64, size }) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + b64
        await img.decode()
        const c = document.createElement('canvas')
        c.width = size
        c.height = size
        const ctx = c.getContext('2d')
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, size, size)
        return c.toDataURL('image/png').split(',')[1]
      }, { b64: pngHi.toString('base64'), size: tam })
      framesIco.push({ tamanho: tam, dados: Buffer.from(png256B64, 'base64') })
    } else {
      // Frames 16..128px vão em DIB 32-bit BGRA (renderização nativa nítida no Windows Explorer)
      const rgbaB64 = await pageTam.evaluate(async ({ b64, size }) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + b64
        await img.decode()
        const c = document.createElement('canvas')
        c.width = size
        c.height = size
        const ctx = c.getContext('2d')
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, size, size)
        const data = ctx.getImageData(0, 0, size, size).data
        let bin = ''
        const chunk = 0x8000
        for (let i = 0; i < data.length; i += chunk) {
          bin += String.fromCharCode(...data.subarray(i, i + chunk))
        }
        return btoa(bin)
      }, { b64: pngHi.toString('base64'), size: tam })
      framesIco.push({ tamanho: tam, dados: rgbaParaIcoDib32(Buffer.from(rgbaB64, 'base64'), tam) })
    }
    await ctxTam.close()
  }

  const icoBuf = empacotarIco(framesIco)
  const icoPath = resolve(ROOT, 'resources/icon.ico')
  writeFileSync(icoPath, icoBuf)
  await ctxIcon.close()

  const rendererIconPath = resolve(ROOT, 'src/renderer/public/icon.png')
  mkdirSync(dirname(rendererIconPath), { recursive: true })
  copyFileSync(iconPath, rendererIconPath)

  // 2. Vitrine BMP 24-bit 840×680 (2× de 420×340)
  const ctxVit = await browser.newContext({ viewport: { width: 420, height: 340 }, deviceScaleFactor: 2 })
  const pageVit = await ctxVit.newPage()
  await pageVit.setContent(htmlVitrine, { waitUntil: 'load' })
  const pngVitrine = await pageVit.screenshot({ type: 'png' })

  // Decodifica o PNG via canvas dentro do próprio Chromium para extrair RGBA puro
  const rgbaBase64 = await pageVit.evaluate(async (pngB64) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + pngB64
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const data = ctx.getImageData(0, 0, c.width, c.height).data
    // Converte Uint8ClampedArray para base64 em blocos
    let bin = ''
    const chunk = 0x8000
    for (let i = 0; i < data.length; i += chunk) {
      bin += String.fromCharCode(...data.subarray(i, i + chunk))
    }
    return { w: c.width, h: c.height, b64: btoa(bin) }
  }, pngVitrine.toString('base64'))

  await ctxVit.close()

  const rgba = Buffer.from(rgbaBase64.b64, 'base64')
  const bmp = rgbaParaBmp24(rgba, rgbaBase64.w, rgbaBase64.h)
  const bmpPath = resolve(ROOT, 'resources/installer-vitrine.bmp')
  writeFileSync(bmpPath, bmp)

  // Salva prévia opcional se --preview <dir> for passado
  const previewIdx = process.argv.indexOf('--preview')
  if (previewIdx !== -1 && process.argv[previewIdx + 1]) {
    const dir = resolve(process.argv[previewIdx + 1])
    mkdirSync(dir, { recursive: true })
    writeFileSync(resolve(dir, 'vitrine-preview.png'), pngVitrine)
    copyFileSync(iconPath, resolve(dir, 'icon-preview.png'))
  }

  console.log(`OK icon.png: ${iconPath} (512x512)`)
  console.log(`OK icon.ico: ${icoPath} (${tamanhosIco.join(', ')} px, ${Math.round(icoBuf.length / 1024)} KB)`)
  console.log(`OK renderer icon.png: ${rendererIconPath}`)
  console.log(`OK installer-vitrine.bmp: ${bmpPath} (${rgbaBase64.w}x${rgbaBase64.h}, ${Math.round(bmp.length / 1024)} KB)`)
} finally {
  await browser.close()
}
