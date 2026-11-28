/**
 * Brazilian Portuguese UI strings. This dictionary defines the set of message keys:
 * other languages must implement every key (see `Messages` in ./index.ts).
 *
 * Interpolation: `{name}`. Plurals: keys ending in `_one` / `_other` used through `tn()`.
 */
export const ptBR = {

  // Navigation

  // Common
  'common.cancel': 'Cancelar',
  'common.close': 'Fechar',
  'common.loading': 'Carregando…',

  'count.items_one': '{count} item',
  'count.items_other': '{count} itens',

  // Dates
  'date.today': 'Hoje',
  'date.yesterday': 'Ontem',

  // Theme / settings

  // Servers


  // Errors

  // Onboarding

  // Timeline / grids

  // Albums / folders

  // Favorites

  // Search

  // Similar photos


  // People

  // Faces (info panel)

  // Viewer

  // Video player
  'video.play': 'Reproduzir',
  'video.pause': 'Pausar',
  'video.mute': 'Silenciar',
  'video.unmute': 'Ativar som',

  // Info panel

  // Selection


  // Copy / move

  // Photo editor
  'editor.cancel': 'Cancelar edição',
  'editor.undo': 'Desfazer',
  'editor.redo': 'Refazer',
  'editor.resetValue': 'Zerar',
  'editor.cropArea': 'Área de corte (use as setas para mover)',
  'editor.aspect': 'Proporção',
  'editor.aspectFree': 'Livre',
  'editor.aspectOriginal': 'Original',
  'editor.aspectSquare': 'Quadrado',
  'editor.groupLight': 'Luz',
  'editor.groupColor': 'Cor',
  'editor.groupDetail': 'Detalhes',
  'editor.adj.exposure': 'Exposição',
  'editor.adj.brightness': 'Brilho',
  'editor.adj.contrast': 'Contraste',
  'editor.adj.highlights': 'Realces',
  'editor.adj.shadows': 'Sombras',
  'editor.adj.whites': 'Brancos',
  'editor.adj.blacks': 'Pretos',
  'editor.adj.saturation': 'Saturação',
  'editor.adj.vibrance': 'Vibração',
  'editor.adj.warmth': 'Temperatura',
  'editor.adj.tint': 'Matiz',
  'editor.adj.clarity': 'Nitidez local',
  'editor.adj.sharpness': 'Nitidez',
  'editor.adj.vignette': 'Vinheta',
  'editor.adj.grain': 'Granulação',
  'editor.adj.fade': 'Desbotar',
  'editor.filter.vivid': 'Vívido',
  'editor.filter.warm': 'Quente',
  'editor.filter.cool': 'Frio',
  'editor.filter.pastel': 'Pastel',
  'editor.filter.vintage': 'Vintage',
  'editor.filter.drama': 'Drama',
  'editor.filter.cinema': 'Cinema',
  'editor.filter.faded': 'Desbotado',
  'editor.filter.mono': 'P&B',
  'editor.filter.noir': 'Noir',
  'editor.filter.sepia': 'Sépia',
  'editor.discard': 'Descartar',


  // Video editor
  'videoEditor.title': 'Editar vídeo',
  'videoEditor.loadError': 'Não foi possível abrir o vídeo para edição.',
  'videoEditor.export': 'Exportar',
  'videoEditor.tools': 'Ferramentas de vídeo',
  'videoEditor.tool.trim': 'Cortar',
  'videoEditor.tool.speed': 'Velocidade',
  'videoEditor.tool.frame': 'Enquadrar',
  'videoEditor.tool.audio': 'Áudio',
  'videoEditor.tool.cursor': 'Cursor',
  'videoEditor.tool.transition': 'Transições',
  'videoEditor.transition.none': 'Nenhuma',
  'videoEditor.transition.fade': 'Dissolver',
  'videoEditor.transition.fadeblack': 'Pelo preto',
  'videoEditor.transition.fadewhite': 'Pelo branco',
  'videoEditor.transition.wipeleft': 'Cortina ←',
  'videoEditor.transition.wiperight': 'Cortina →',
  'videoEditor.transition.wipeup': 'Cortina ↑',
  'videoEditor.transition.wipedown': 'Cortina ↓',
  'videoEditor.transition.slideleft': 'Empurrar ←',
  'videoEditor.transition.slideright': 'Empurrar →',
  'videoEditor.transition.slideup': 'Empurrar ↑',
  'videoEditor.transition.slidedown': 'Empurrar ↓',
  'videoEditor.transition.circleopen': 'Abrir círculo',
  'videoEditor.transition.circleclose': 'Fechar círculo',
  'videoEditor.transition.crossfade': 'Mixar som',
  'videoEditor.transitionAt': 'Corte em {at}',
  'videoEditor.transitionDuration': 'Duração',
  'videoEditor.transitionPreview': 'Ver transição',
  'videoEditor.transitionAll': 'Usar em todos',
  'videoEditor.transitionNoneAll': 'Tirar de todos',
  'videoEditor.transitionAllDone': 'Transição aplicada a {n} cortes',
  'videoEditor.transitionHint': 'Transições ficam entre dois trechos encostados. Use Dividir para criar um corte, ou junte os trechos.',
  'videoEditor.transitionMarker': 'Transição em {at}',
  'videoEditor.addTransitionMarker': 'Adicionar transição em {at}',
  'videoEditor.timeline': 'Linha do tempo (← → para mover quadro a quadro)',
  'videoEditor.zoomIn': 'Aproximar linha do tempo',
  'videoEditor.zoomOut': 'Afastar linha do tempo',
  'videoEditor.trimStart': 'Arrastar início do trecho',
  'videoEditor.trimEnd': 'Arrastar fim do trecho',
  'videoEditor.rangeStart': 'Início do GIF',
  'videoEditor.rangeEnd': 'Fim do GIF',
  'videoEditor.seconds': '{value} s',
  'videoEditor.previewUnavailable': 'Este navegador não consegue reproduzir este vídeo, mas a edição e a exportação funcionam normalmente (o servidor converte).',
  'videoEditor.split': 'Dividir',
  'videoEditor.splitTooClose': 'Mova a linha branca para longe das bordas do trecho para dividir.',
  'videoEditor.deleteClip': 'Excluir trecho',
  'videoEditor.duplicate': 'Duplicar',
  'videoEditor.add': 'Adicionar mídia',
  'videoEditor.dragToMove': 'Arraste para mover o trecho (também para outra camada)',
  'videoEditor.addLayer': 'Nova camada',
  'videoEditor.addAudio': 'Nova trilha de áudio',
  'videoEditor.unlinkAudio': 'Desvincular áudio',
  'videoEditor.unlinkVideo': 'Desvincular do vídeo',
  'videoEditor.linked': 'Vídeo e áudio vinculados: editados juntos',
  'videoEditor.layerN': 'Camada {n}',
  'videoEditor.audioTrackN': 'Áudio {n}',
  'videoEditor.clipInfo': '{track} · começa em {at} · {length}',
  'videoEditor.volume': 'Volume do trecho',
  'videoEditor.showLayer': 'Mostrar camada',
  'videoEditor.hideLayer': 'Ocultar camada',
  'videoEditor.muteTrack': 'Silenciar trilha',
  'videoEditor.unmuteTrack': 'Ativar som da trilha',
  'videoEditor.removeTrack': 'Remover trilha',
  'videoEditor.tooManyTracks': 'Limite de {max} trilhas atingido.',
  'videoEditor.closeGaps': 'Juntar trechos (remover espaços pretos)',
  'videoEditor.speedAll': 'Aplicar a todos os trechos',
  'videoEditor.aspectStories': '9:16 Reels',
  'videoEditor.rotateLeft': 'Girar ←',
  'videoEditor.rotateRight': 'Girar →',
  'videoEditor.flip': 'Espelhar',
  'videoEditor.resetFrame': 'Redefinir',
  'videoEditor.muteAll': 'Tirar todo o som',
  'videoEditor.unmuteAll': 'Devolver o som',
  'videoEditor.tooManyClips': 'Limite de {max} trechos atingido.',
  'videoEditor.discardTitle': 'Descartar edições?',
  'videoEditor.discardBody': 'As alterações feitas neste vídeo serão perdidas.',

  // Video export

  // Video jobs (background)
} as const
