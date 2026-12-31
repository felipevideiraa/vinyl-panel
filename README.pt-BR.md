# Vinyl Panel

[English](README.md) | **Português (Brasil)**

Extensão do GNOME Shell que coloca o YouTube Music ao lado do relógio: a música atual, os controles e um cartão com a capa em vinil girando.

![A música ao lado do relógio e o cartão aberto, com e sem letra](docs/screenshot.png)

- Música atual e botões anterior, tocar e próxima na barra do topo. O relógio continua no centro.
- Clique na música para abrir o cartão: capa girando, barra de progresso ondulada, aleatório e repetir.
- Role o mouse sobre a música para mudar o volume.
- Letra sincronizada, opcional.
- Some da barra quando o player fecha. Com o cartão fechado, nada fica rodando em segundo plano.
- Em inglês e português do Brasil.

## Quais players funcionam

Qualquer app que ofereça os controles de mídia padrão do Linux (MPRIS). Por padrão, só aparecem o Vinyl Player e os apps com "YouTube Music"
no nome. Usa no navegador ou com outro app? Escolha **Qualquer player de mídia** nas preferências.

Aleatório, repetir, volume e avançar só aparecem ou funcionam quando o player oferece esses controles. O botão de curtir precisa de um método
`ToggleLike` na interface `org.mpris.MediaPlayer2.Player` do player. Ele não faz parte do padrão MPRIS, então a maioria dos players não mostra
esse botão.

## Instalação

Precisa do GNOME 46 ao 50 (Ubuntu 24.04 ao 26.04), além de `git` e `gettext`.

```bash
git clone https://github.com/felipevideiraa/vinyl-panel.git
cd vinyl-panel
./build.sh --install
```

Saia da sessão, entre de novo e ligue o **Vinyl Panel** no app Extensões.

## Vinyl Player, o app que acompanha a extensão

Em [`player/`](player/) está o código do Vinyl Player, uma janela não oficial do YouTube Music que aceita todos os controles do cartão, inclusive
curtir, aleatório e repetir. Ele é opcional: a extensão funciona sem ele.

- **Snap:** o `vinyl-player` foi enviado à Snap Store e aguarda revisão, então ainda não dá para instalar por lá. Enquanto isso, monte com
  `cd player && ./build.sh --install`.
- **Login:** na página de login do Google, o app se identifica como Firefox, porque o Google não permite login em navegadores embutidos. Não é
  preciso ter o Firefox instalado. O Google pode bloquear isso a qualquer momento.
- **Sem conta**, o YouTube pode interromper a música antes de 1 minuto.

## Privacidade

Não há telemetria. A extensão baixa a capa do endereço informado pelo player. Quando você liga a letra (desligada por padrão), ela envia o nome
da música e do artista ao [lrclib.net](https://lrclib.net).

## Como contribuir

```bash
./build.sh && test/run.sh
test/on-ubuntu.sh noble  # os mesmos testes no GNOME de outro Ubuntu (noble = 24.04); ocupa ~1,5 GB e precisa do bubblewrap
test/two-monitors.sh   # botões da barra num segundo monitor; baixa a Multi Monitor Bar
```

Os testes rodam num GNOME Shell separado e invisível, com um player falso, sem mexer na sua sessão. Eles precisam de `gjs`, `python3` e
`glib-compile-schemas`. Para incluir outra versão do GNOME, acrescente-a em `shell-version`, no `src/metadata.json`, depois que os testes
passarem nela.

Para traduzir, copie `po/vinyl-panel.pot` para `po/<idioma>.po` e preencha.

## Créditos e licença

Inspirada na [Spotify Controller](https://extensions.gnome.org/extension/9315/spotify-controller/). Muito obrigado a
[Narkagni](https://github.com/NarkAgni/spotify-controller), que criou uma extensão tão boa, bonita e funcional.

[GPL-2.0-or-later](LICENSE). Projeto não oficial, sem vínculo com o Google ou o YouTube nem aprovação deles.
YouTube Music é uma marca da Google LLC.
