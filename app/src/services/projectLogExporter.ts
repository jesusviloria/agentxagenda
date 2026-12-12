import type {
  ProjectDevSessionFormat,
  ProjectDevSessionRecord,
  ProjectDevSessionScope,
  ProjectHistoryEvent,
  ProjectItem,
  ProjectLogCategory,
  ProjectLogEntry,
  ProjectLogStatus,
  TaskItem,
} from '../types/agenda'
import { formatTimestampEs, getBogotaNow } from '../utils/dateTime'
import {
  filterProjectLogEntries,
  PRIORITY_WEIGHT,
  PROJECT_LOG_CATEGORY_LABELS,
  PROJECT_LOG_PRIORITY_LABELS,
  PROJECT_LOG_STATUS_LABELS,
  type ProjectLogRecentWindow,
} from './repositories/projectLogRepository'
import { PROJECT_STATUS_LABELS } from './repositories/projectsRepository'

export interface GenerateProjectBriefParams {
  project: ProjectItem
  entries: ProjectLogEntry[]
  tasks: TaskItem[]
  sessions: ProjectDevSessionRecord[]
  history: ProjectHistoryEvent[]
  scope: ProjectDevSessionScope
  format: ProjectDevSessionFormat
  categoryFilter?: ProjectLogCategory
  recentWindow?: ProjectLogRecentWindow
  sessionObjective?: string
  nowMs?: number
}

export interface GeneratedProjectDocument {
  title: string
  fileName: string
  markdown: string
  includedEntryIds: string[]
  includedCount: number
}

const RECENT_WINDOW_LABELS: Record<ProjectLogRecentWindow, string> = {
  '24h': 'Últimas 24 horas',
  '7d': 'Últimos 7 días',
  '30d': 'Últimos 30 días',
  since_last_session: 'Desde la última sesión de desarrollo',
}

function slugifyFilePart(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'proyecto'
  )
}

function isPendingLike(entry: ProjectLogEntry): boolean {
  return (
    entry.status === 'pending' ||
    entry.status === 'in_progress' ||
    entry.status === 'in_review'
  )
}

function sortByPriorityAndDate(list: ProjectLogEntry[]): ProjectLogEntry[] {
  return [...list].sort((a, b) => {
    const p = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority]
    if (p !== 0) return p
    return b.updatedAt.localeCompare(a.updatedAt)
  })
}

const DECISION_STATUS_LABELS: Record<ProjectLogStatus, string> = {
  pending: 'Aprobada · pendiente de aplicar',
  in_progress: 'Aprobada · en aplicación',
  in_review: 'Aprobada · en verificación',
  implemented: 'Aprobada · aplicada',
  discarded: 'Descartada',
}

function formatEntryMarkdown(entry: ProjectLogEntry, tasksMap: Map<string, TaskItem>): string {
  const lines: string[] = []
  const priorityLabel = PROJECT_LOG_PRIORITY_LABELS[entry.priority]
  const statusLabel =
    entry.category === 'decision'
      ? DECISION_STATUS_LABELS[entry.status]
      : PROJECT_LOG_STATUS_LABELS[entry.status]
  lines.push(`- **[${priorityLabel}] ${entry.title}** _(${statusLabel})_`)
  if (entry.description) {
    lines.push(`  - Descripción: ${entry.description}`)
  }
  if (entry.affectedSection) {
    lines.push(`  - Módulo / sección afectada: \`${entry.affectedSection}\``)
  }
  if (entry.tags.length > 0) {
    lines.push(`  - Etiquetas: ${entry.tags.map((t) => `#${t}`).join(', ')}`)
  }
  if (entry.notes) {
    lines.push(`  - Notas: ${entry.notes}`)
  }
  if (entry.attachments.length > 0) {
    const names = entry.attachments
      .map((a) => `${a.fileName}${a.caption ? ` (${a.caption})` : ''}`)
      .join(', ')
    lines.push(`  - Evidencias adjuntas (${entry.attachments.length}): ${names}`)
  }
  if (entry.linkedTaskId) {
    const linked = tasksMap.get(entry.linkedTaskId)
    if (linked) {
      lines.push(
        `  - Tarea operativa relacionada: "${linked.title}" (${linked.completed ? 'completada' : 'pendiente'})`,
      )
    }
  }
  if (entry.implementedAt) {
    const implementedLabel =
      entry.category === 'decision' ? 'Confirmada aplicada' : 'Confirmado implementado'
    lines.push(`  - ${implementedLabel}: ${formatTimestampEs(entry.implementedAt)}`)
  }
  return lines.join('\n')
}

function renderEntrySection(
  heading: string,
  list: ProjectLogEntry[],
  tasksMap: Map<string, TaskItem>,
  emptyMessage: string,
): string {
  const sorted = sortByPriorityAndDate(list)
  const body =
    sorted.length > 0
      ? sorted.map((entry) => formatEntryMarkdown(entry, tasksMap)).join('\n')
      : `- ${emptyMessage}`
  return `## ${heading}\n\n${body}`
}

/**
 * Genera un documento técnico en Markdown determinista a partir EXCLUSIVAMENTE
 * de los registros reales del proyecto (nunca inventa datos técnicos ni convierte
 * ideas no aprobadas en órdenes de desarrollo).
 */
export function generateProjectAIDocument(
  params: GenerateProjectBriefParams,
): GeneratedProjectDocument {
  const {
    project,
    entries,
    tasks,
    sessions,
    history,
    scope,
    format,
    categoryFilter = 'error',
    recentWindow = '7d',
    sessionObjective = '',
    nowMs = Date.now(),
  } = params

  const activeEntries = entries.filter((e) => !e.deletedAt && !e.archivedAt && e.projectId === project.id)
  const projectTasks = tasks.filter((t) => !t.deletedAt && t.projectId === project.id)
  const tasksMap = new Map<string, TaskItem>()
  for (const t of projectTasks) tasksMap.set(t.id, t)

  const lastSession = sessions
    .filter((s) => !s.deletedAt && s.projectId === project.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null

  const dateKey = getBogotaNow(new Date(nowMs)).dateKey
  const generatedLabel = formatTimestampEs(new Date(nowMs).toISOString())
  const formatLabel = format === 'chatgpt' ? 'ChatGPT (análisis y definición)' : 'Antigravity (especificación técnica)'

  // Determinar registros incluidos según el alcance
  let scopedEntries: ProjectLogEntry[] = []
  let scopeTitle = ''

  if (scope === 'category') {
    scopedEntries = activeEntries.filter((e) => e.category === categoryFilter)
    scopeTitle = `Solo ${PROJECT_LOG_CATEGORY_LABELS[categoryFilter].toLowerCase()}`
  } else if (scope === 'recent') {
    scopedEntries = filterProjectLogEntries(activeEntries, {
      projectId: project.id,
      recentWindow,
      lastSessionAt: lastSession?.createdAt ?? null,
      nowMs,
    })
    scopeTitle = `Novedades recientes · ${RECENT_WINDOW_LABELS[recentWindow]}`
  } else if (scope === 'next_session') {
    scopedEntries = activeEntries
    scopeTitle = 'Próxima sesión de desarrollo'
  } else {
    scopedEntries = activeEntries
    scopeTitle = 'Resumen completo del proyecto'
  }

  const ideasPending = activeEntries.filter((e) => e.category === 'idea' && isPendingLike(e))
  const errorsPending = activeEntries.filter((e) => e.category === 'error' && isPendingLike(e))
  const improvementsPending = activeEntries.filter(
    (e) => e.category === 'improvement' && isPendingLike(e),
  )
  const implementationsPending = activeEntries.filter(
    (e) => e.category === 'implementation' && isPendingLike(e),
  )
  const researchActive = activeEntries.filter(
    (e) => e.category === 'research' && e.status !== 'discarded',
  )
  const activeDecisions = activeEntries.filter(
    (e) => e.category === 'decision' && e.status !== 'discarded',
  )
  // Excluir decisiones de "Qué se ha desarrollado" para evitar duplicidad con la sección de decisiones
  const implementedEntries = activeEntries.filter(
    (e) => e.status === 'implemented' && e.category !== 'decision',
  )

  const pendingWorkEntries = sortByPriorityAndDate([
    ...errorsPending,
    ...implementationsPending,
    ...improvementsPending,
  ])

  const allEvidenceLines = scopedEntries.flatMap((entry) =>
    entry.attachments.map(
      (att) =>
        `- **${att.fileName}** (${Math.max(1, Math.round(att.sizeBytes / 1024))} KB) — asociada a _[${PROJECT_LOG_CATEGORY_LABELS[entry.category]}] ${entry.title}_${att.caption ? `: ${att.caption}` : ''}`,
    ),
  )

  const recentHistory = history
    .filter((h) => !h.deletedAt && h.projectId === project.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10)

  const sections: string[] = []

  // Encabezado común
  sections.push(
    [
      `# ${project.name} — ${scopeTitle}`,
      '',
      `- **Formato:** ${formatLabel}`,
      `- **Fecha de generación:** ${generatedLabel}`,
      `- **Estado del proyecto:** ${PROJECT_STATUS_LABELS[project.status]}`,
      `- **Registros incluidos:** ${scopedEntries.length}`,
    ].join('\n'),
  )

  if (scope === 'next_session') {
    // 11 secciones obligatorias para "Preparar próxima sesión"
    sections.push(`## 1. Nombre del proyecto\n\n${project.name}`)

    sections.push(
      [
        '## 2. Contexto general',
        '',
        project.description ? `- **Descripción:** ${project.description}` : '- **Descripción:** No registrada.',
        project.goal ? `- **Objetivo del proyecto:** ${project.goal}` : '- **Objetivo del proyecto:** No registrado.',
        project.notes ? `- **Notas del proyecto:** ${project.notes}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
    )

    sections.push(
      renderEntrySection(
        '3. Qué se ha desarrollado anteriormente (confirmado implementado)',
        implementedEntries,
        tasksMap,
        'Aún no hay registros marcados como implementados en la Bitácora.',
      ),
    )

    const completedTasksCount = projectTasks.filter((t) => t.completed).length
    const pendingTasksCount = projectTasks.length - completedTasksCount
    sections.push(
      [
        '## 4. Estado actual',
        '',
        `- Estado general: **${PROJECT_STATUS_LABELS[project.status]}**`,
        `- Tareas operativas: **${pendingTasksCount} pendientes** · **${completedTasksCount} completadas**`,
        `- Bitácora activa: **${errorsPending.length} errores**, **${implementationsPending.length} implementaciones**, **${improvementsPending.length} mejoras**, **${ideasPending.length} ideas sin aprobar**, **${researchActive.length} investigaciones**, **${activeDecisions.length} decisiones vigentes**.`,
        lastSession
          ? `- Última sesión preparada: **${lastSession.title}** (${formatTimestampEs(lastSession.createdAt)}).`
          : '- Última sesión preparada: Ninguna registrada previamente.',
      ].join('\n'),
    )

    sections.push(
      renderEntrySection(
        '5. Decisiones técnicas importantes (ya aprobadas)',
        activeDecisions,
        tasksMap,
        'No hay decisiones técnicas registradas todavía.',
      ),
    )

    sections.push(
      renderEntrySection(
        '6. Errores pendientes',
        errorsPending,
        tasksMap,
        'No hay errores pendientes registrados.',
      ),
    )

    sections.push(
      renderEntrySection(
        '7. Funcionalidades por implementar (pendientes)',
        implementationsPending,
        tasksMap,
        'No hay implementaciones pendientes registradas.',
      ),
    )

    sections.push(
      renderEntrySection(
        '8. Mejoras pendientes',
        improvementsPending,
        tasksMap,
        'No hay mejoras pendientes registradas.',
      ),
    )

    // Diferenciar explícitamente ideas NO aprobadas e investigaciones (nunca como órdenes)
    if (ideasPending.length > 0 || researchActive.length > 0) {
      const exploratoryParts: string[] = []
      if (ideasPending.length > 0) {
        exploratoryParts.push(
          '### Ideas todavía NO aprobadas (solo evaluación, NO son órdenes de desarrollo)\n\n' +
            sortByPriorityAndDate(ideasPending)
              .map((e) => formatEntryMarkdown(e, tasksMap))
              .join('\n'),
        )
      }
      if (researchActive.length > 0) {
        exploratoryParts.push(
          '### Investigaciones abiertas\n\n' +
            sortByPriorityAndDate(researchActive)
              .map((e) => formatEntryMarkdown(e, tasksMap))
              .join('\n'),
        )
      }
      sections.push(`## Ideas sin aprobar e investigaciones\n\n${exploratoryParts.join('\n\n')}`)
    }

    sections.push(
      `## 9. Evidencias disponibles\n\n${
        allEvidenceLines.length > 0
          ? allEvidenceLines.join('\n')
          : '- No hay capturas ni evidencias adjuntas en los registros incluidos.'
      }`,
    )

    const topPriorities = pendingWorkEntries.slice(0, 5)
    sections.push(
      `## 10. Prioridades recomendadas (basadas únicamente en prioridad registrada)\n\n${
        topPriorities.length > 0
          ? topPriorities
              .map(
                (e, i) =>
                  `${i + 1}. **[${PROJECT_LOG_PRIORITY_LABELS[e.priority]} · ${PROJECT_LOG_CATEGORY_LABELS[e.category]}]** ${e.title}${e.affectedSection ? ` (\`${e.affectedSection}\`)` : ''}`,
              )
              .join('\n')
          : '- No hay errores, implementaciones ni mejoras pendientes con prioridad asignada.'
      }`,
    )

    sections.push(
      `## 11. Objetivo de la próxima sesión\n\n${
        sessionObjective.trim()
          ? sessionObjective.trim()
          : 'Revisar los errores y funcionalidades pendientes priorizados arriba y acordar el alcance exacto antes de implementar.'
      }`,
    )
  } else if (scope === 'full_project') {
    sections.push(
      [
        '## Contexto y estado general',
        '',
        project.description ? `- **Descripción:** ${project.description}` : '- **Descripción:** No registrada.',
        project.goal ? `- **Objetivo:** ${project.goal}` : '- **Objetivo:** No registrado.',
        project.notes ? `- **Notas:** ${project.notes}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
    )

    sections.push(
      renderEntrySection(
        'Errores pendientes',
        errorsPending,
        tasksMap,
        'Sin errores pendientes.',
      ),
    )
    sections.push(
      renderEntrySection(
        'Implementaciones pendientes',
        implementationsPending,
        tasksMap,
        'Sin implementaciones pendientes.',
      ),
    )
    sections.push(
      renderEntrySection(
        'Mejoras pendientes',
        improvementsPending,
        tasksMap,
        'Sin mejoras pendientes.',
      ),
    )
    sections.push(
      renderEntrySection(
        'Ideas pendientes (aún no aprobadas para desarrollo)',
        ideasPending,
        tasksMap,
        'Sin ideas pendientes.',
      ),
    )
    sections.push(
      renderEntrySection(
        'Investigaciones',
        researchActive,
        tasksMap,
        'Sin investigaciones registradas.',
      ),
    )
    sections.push(
      renderEntrySection(
        'Decisiones técnicas vigentes (ya aprobadas)',
        activeDecisions,
        tasksMap,
        'Sin decisiones registradas.',
      ),
    )
    sections.push(
      renderEntrySection(
        'Trabajo ya implementado',
        implementedEntries,
        tasksMap,
        'Sin elementos marcados como implementados.',
      ),
    )

    if (allEvidenceLines.length > 0) {
      sections.push(`## Evidencias disponibles\n\n${allEvidenceLines.join('\n')}`)
    }

    sections.push(
      `## Historial reciente relevante\n\n${
        recentHistory.length > 0
          ? recentHistory
              .map((h) => `- ${formatTimestampEs(h.createdAt)} — ${h.summary}`)
              .join('\n')
          : '- Sin eventos recientes en el historial.'
      }`,
    )
  } else if (scope === 'category') {
    const label = PROJECT_LOG_CATEGORY_LABELS[categoryFilter]
    if (project.description || project.goal) {
      sections.push(
        `## Contexto del proyecto\n\n${[
          project.description ? `- **Descripción:** ${project.description}` : null,
          project.goal ? `- **Objetivo:** ${project.goal}` : null,
        ]
          .filter(Boolean)
          .join('\n')}`,
      )
    }
    const noteForIdeas =
      categoryFilter === 'idea'
        ? '\n\n> Nota: Estos registros son **ideas en evaluación**, no órdenes aprobadas de desarrollo.\n'
        : ''
    sections.push(
      `${renderEntrySection(
        `Registros de categoría: ${label}`,
        scopedEntries,
        tasksMap,
        `No hay registros en la categoría ${label}.`,
      )}${noteForIdeas}`,
    )
    if (allEvidenceLines.length > 0) {
      sections.push(`## Evidencias adjuntas\n\n${allEvidenceLines.join('\n')}`)
    }
  } else {
    // scope === 'recent'
    const sessionReferenceDetail =
      recentWindow === 'since_last_session'
        ? lastSession
          ? ` (desde la última sesión registrada el ${formatTimestampEs(lastSession.createdAt)})`
          : ' (sin sesión anterior registrada todavía; se muestran los registros activos no revisados)'
        : ''
    sections.push(
      `## Contexto\n\n- Ventana filtrada: **${RECENT_WINDOW_LABELS[recentWindow]}**${sessionReferenceDetail}`,
    )
    sections.push(
      renderEntrySection(
        'Novedades recientes registradas',
        scopedEntries,
        tasksMap,
        recentWindow === 'since_last_session' && lastSession
          ? 'No hay registros nuevos ni modificados desde la última sesión de desarrollo.'
          : 'No hay registros creados o actualizados dentro de este período.',
      ),
    )
    if (allEvidenceLines.length > 0) {
      sections.push(`## Evidencias adjuntas\n\n${allEvidenceLines.join('\n')}`)
    }
  }

  // Bloque final adaptado estrictamente al formato ChatGPT o Antigravity
  if (format === 'chatgpt') {
    sections.push(
      [
        '## Guía para esta sesión con ChatGPT',
        '',
        '- **Objetivo:** Analizar prioridades, aclarar preguntas pendientes y definir el alcance de la próxima iteración.',
        '- **Regla de fidelidad:** Trabajar estrictamente con los hechos y registros incluidos en este documento, sin asumir implementaciones no documentadas ni inventar aprobaciones.',
        '- **Separación de autorizaciones:** Las entradas en **Decisiones técnicas (ya aprobadas)** representan decisiones tomadas por el usuario (con su estado de aplicación indicado); las **Ideas** todavía requieren evaluación y autorización expresa antes de pasar a desarrollo.',
        '- **Preguntas sugeridas para iniciar:**',
        '  1. ¿Qué errores o implementaciones deberían atenderse primero según impacto y riesgo?',
        '  2. ¿Qué decisiones o investigaciones conviene cerrar antes de pasar a código?',
        '  3. ¿Qué criterios de aceptación y pruebas deben quedar definidos antes de entregar instrucciones a Antigravity?',
      ].join('\n'),
    )
  } else {
    // Formato Antigravity: especificaciones técnicas + restricciones estrictas
    const knownSections = Array.from(
      new Set(
        scopedEntries
          .map((e) => e.affectedSection?.trim())
          .filter((s): s is string => Boolean(s)),
      ),
    )

    sections.push(
      [
        '## Especificación para Antigravity (borrador sujeto a aprobación)',
        '',
        '### Alcance registrado',
        '- Trabajar únicamente sobre los errores, implementaciones y mejoras explícitamente aprobados por el usuario en este documento.',
        '- Respetar las **Decisiones técnicas importantes (ya aprobadas)** según su estado de aplicación registrado (`pendiente de aplicar`, `en aplicación`, `en verificación` o `aplicada`).',
        '- Las **ideas** listadas NO constituyen órdenes de implementación y requieren autorización expresa del usuario.',
        '',
        '### Módulos / secciones relacionadas (según registros)',
        knownSections.length > 0
          ? knownSections.map((s) => `- \`${s}\``).join('\n')
          : '- No se especificaron módulos o archivos en los registros; inspeccionar el repositorio antes de proponer cambios.',
        '',
        '### Restricciones obligatorias',
        '- No ejecutar modificaciones, migraciones SQL, cambios en Supabase ni despliegues a producción que no hayan sido aprobados explícitamente.',
        '- No borrar datos existentes ni alterar claves de `localStorage` vigentes.',
        '- No inventar requisitos ni comportamientos no respaldados por el código o estos registros.',
        '',
        '### Pruebas y criterios de aceptación sugeridos',
        '- Verificar build y lint sin errores ni advertencias.',
        '- Ejecutar pruebas unitarias y de regresión con datos sintéticos sobre cada ítem aprobado.',
        '- Confirmar experiencia móvil y escritorio en tema claro y oscuro antes de solicitar aprobación final.',
      ].join('\n'),
    )
  }

  const includedEntryIds = Array.from(new Set(scopedEntries.map((e) => e.id)))
  const slug = slugifyFilePart(project.name)
  const scopeSlug =
    scope === 'category'
      ? categoryFilter
      : scope === 'recent'
        ? `recientes-${recentWindow}`
        : scope === 'next_session'
          ? 'proxima-sesion'
          : 'completo'

  return {
    title: `${project.name} · ${scopeTitle}`,
    fileName: `bitacora-${slug}-${scopeSlug}-${format}-${dateKey}.md`,
    markdown: sections.join('\n\n---\n\n'),
    includedEntryIds,
    includedCount: includedEntryIds.length,
  }
}

export async function copyMarkdownToClipboard(markdown: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(markdown)
      return true
    } catch {
      // Fallback textarea abajo
    }
  }
  if (typeof document === 'undefined') return false
  try {
    const area = document.createElement('textarea')
    area.value = markdown
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

export function downloadMarkdownDocument(fileName: string, markdown: string): void {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
