// SPDX-License-Identifier: GPL-2.0-or-later
'use strict';
// To translate, add a language here. Missing texts fall back to English.
const { app } = require('electron');
const TEXTS = {
  pt: {
    Home: 'Início', Back: 'Voltar', Forward: 'Avançar', Reload: 'Recarregar', About: 'Sobre', Quit: 'Sair',
    'Unofficial app, not affiliated with or endorsed by Google or YouTube. Free software under GPL-2.0-or-later.':
      'App não oficial, sem vínculo com o Google ou o YouTube nem aprovação deles. Software livre sob a GPL-2.0-or-later.',
    Repeat: 'Repetir', 'Repeat off': 'Repetição desativada', 'Repeat all': 'Repetir tudo', 'Repeat this track': 'Repetir esta música',
    Edit: 'Editar', Cut: 'Recortar', Copy: 'Copiar', Paste: 'Colar', 'Select all': 'Selecionar tudo',
    View: 'Exibir', 'Zoom in': 'Aumentar', 'Zoom out': 'Diminuir', 'Normal size': 'Tamanho normal', 'Full screen': 'Tela cheia',
  },
};
exports.t = (text) => TEXTS[app.getLocale().split('-')[0]]?.[text] ?? text;
