<template>
  <FaDialog
    v-model="visible"
    :title="$t('common.bid.prepReport.title')"
    width="min(1600px, calc(100vw - 32px))"
    dialog-class="bid-prep-report-dialog"
    append-to-body
    close-on-press-escape
    :close-on-click-modal="false"
    @closed="onClosed"
  >
    <div v-loading="loading" class="report-shell" :aria-busy="loading">
      <header class="report-head">
        <div class="head-copy">
          <div class="title-line">
            <ElIcon class="report-icon"><FaSvgIcon icon="ri:file-list-3-line" /></ElIcon>
            <h2>{{ $t('common.bid.prepReport.title') }}</h2>
            <ElTag :type="(summary?.metrics.batch_failed ?? 0) > 0 ? 'warning' : 'success'" size="small">
              {{ (summary?.metrics.batch_failed ?? 0) > 0 ? $t('common.bid.prepReport.parseWithGaps') : $t('common.bid.prepReport.parseComplete') }}
            </ElTag>
          </div>
        </div>
        <div class="head-actions">
          <div v-if="PREP_REPORT_REVIEW_ENTRIES" class="view-toggle" role="group" :aria-label="$t('common.bid.prepReport.viewToggleLabel')">
            <button type="button" class="view-toggle-btn" :class="{ active: viewMode === 'writing' }" :aria-pressed="viewMode === 'writing'" data-view="writing" @click="setViewMode('writing')">
              <FaSvgIcon icon="ri:edit-box-line" />{{ $t('common.bid.prepReport.writingView') }}
            </button>
            <button type="button" class="view-toggle-btn" :class="{ active: viewMode === 'review' }" :aria-pressed="viewMode === 'review'" data-view="review" @click="setViewMode('review')">
              <FaSvgIcon icon="ri:article-line" />{{ $t('common.bid.prepReport.reviewView') }}
            </button>
          </div>
          <ElButton v-if="PREP_REPORT_REVIEW_ENTRIES" text class="legacy-report-btn" :aria-label="$t('common.bid.prepReport.legacyReport')" @click="legacyVisible = true"><FaSvgIcon icon="ri:history-line" />{{ $t('common.bid.prepReport.legacyReport') }}</ElButton>
          <ElButton text circle :aria-label="$t('common.bid.prepReport.closeReport')" @click="visible = false"><ElIcon><FaSvgIcon icon="ri:close-line" /></ElIcon></ElButton>
        </div>
      </header>

      <div v-if="error" class="report-error" role="alert">{{ error }} <ElButton link type="primary" @click="loadAll">{{ $t('common.bid.prepReport.retry') }}</ElButton></div>
      <div v-else-if="viewMode === 'writing'" v-loading="writingLoading" class="writing-view" :aria-busy="writingLoading">
        <div ref="writingScrollRef" class="writing-scroll">
          <div class="writing-inner">
            <ElAlert v-if="writing?.degraded" :title="writing.degraded_hint || ''" type="info" :closable="false" />
            <div v-if="writingError" class="writing-error" role="alert">
              {{ writingError }}
              <ElButton link type="primary" @click="reloadWriting">{{ $t('common.bid.prepReport.retry') }}</ElButton>
            </div>
            <!-- 施工图抬头：项目名 · 报警概览 · 评分总分 -->
            <header class="blueprint-head">
              <div class="blueprint-top">
                <h3 class="blueprint-heading">
                  <template v-if="writingProjectName">{{ writingProjectName }}<span class="blueprint-sep">——</span></template>{{ $t('common.bid.prepReport.blueprintTitle') }}
                </h3>
                <span v-if="scoringSummary" class="blueprint-total">
                  {{ $t('common.bid.prepReport.scoringSummaryTotal', { points: scoringSummary.total_points }) }} ·
                  {{ $t('common.bid.prepReport.scoringSummaryRules', { count: scoringSummary.rules.length }) }}
                </span>
              </div>
              <!-- 报警条：红=结构性丢失，黄=提示项；默认收起，展开逐条看缺口 -->
              <section v-if="gaps.length" class="alarm-bar">
                <button type="button" class="alarm-toggle" :aria-expanded="alarmOpen" @click="alarmOpen = !alarmOpen">
                  <FaSvgIcon icon="ri:alarm-warning-line" />
                  <span class="alarm-count">{{ $t('common.bid.prepReport.alarmToggle', { count: gaps.length }) }}</span>
                  <span class="alarm-split">
                    <i class="alarm-dot red" />
                    <i class="alarm-dot yellow" />
                    {{ $t('common.bid.prepReport.alarmLevelSplit', { red: redGapCount, yellow: yellowGapCount }) }}
                  </span>
                  <FaSvgIcon class="chevron" icon="ep:arrow-down" />
                </button>
                <ul v-if="alarmOpen" class="alarm-list">
                  <li v-for="(gap, index) in gaps" :key="`${gap.kind}-${index}`" class="alarm-item">
                    <i class="alarm-dot" :class="gap.level" />
                    <button v-if="gap.section_id" type="button" class="alarm-message alarm-link" @click="jumpToSection(gap.section_id)">
                      {{ gap.message }}
                    </button>
                    <span v-else class="alarm-message">{{ gap.message }}</span>
                  </li>
                </ul>
              </section>
            </header>

            <!-- 投标关键信息卡：截止/开标/递交/份数一次看全，临期（≤7 天）标红。 -->
            <section class="key-info-card">
              <header class="panel-head">
                <FaSvgIcon icon="ri:information-line" />
                <h4>{{ $t('common.bid.prepReport.keyInfoCardTitle') }}</h4>
              </header>
              <div v-if="keyInfoEntries.length || countdown" class="key-info-grid">
                <div v-for="entry in keyInfoEntries" :key="entry.key" class="key-info-cell">
                  <span class="key-info-label">{{ entry.label }}</span>
                  <strong class="key-info-value">{{ entry.value }}</strong>
                </div>
                <div v-if="countdown" class="key-info-cell countdown-cell" :class="{ urgent: countdown.urgent }">
                  <span class="key-info-label">{{ $t('common.bid.prepReport.keyInfoCountdownLabel') }}</span>
                  <strong class="key-info-value">{{ countdown.label }}</strong>
                </div>
              </div>
              <p v-else-if="!writingLoading" class="panel-hint">{{ $t('common.bid.prepReport.keyInfoEmpty') }}</p>
            </section>

            <!-- 章节正文：评分章节（按分值降序）+ 非评分分组（要求分组）。 -->
            <section class="blueprint-body">
              <article v-for="chapter in scoringChapters" :key="chapter.id" class="blueprint-chapter" :data-outline-id="chapter.id">
                <button type="button" class="chapter-head" :aria-expanded="isChapterOpen(chapter.id)" @click="toggleChapter(chapter.id)">
                  <span class="chapter-no">{{ chapter.no }}</span>
                  <span class="chapter-title">{{ chapter.title }}</span>
                  <span class="chapter-meta">
                    <span v-if="chapter.points !== null">{{ $t('common.bid.prepReport.outlinePoints', { points: chapter.points }) }}</span>
                    <span v-if="chapter.points !== null && chapter.nature">·</span>
                    <span v-if="chapter.nature">{{ natureLabel(chapter.nature) }}</span>
                  </span>
                  <FaSvgIcon class="chevron" icon="ep:arrow-down" />
                </button>

                <div v-if="isChapterOpen(chapter.id)" class="chapter-body">
                  <section v-if="chapter.requirementPoints.length" class="chapter-block">
                    <h5 class="chapter-label">{{ $t('common.bid.prepReport.requirementPointsTitle') }}</h5>
                    <ul class="chapter-points">
                      <li v-for="(point, index) in chapter.requirementPoints" :key="point.point_id">
                        <span class="item-no">{{ index + 1 }}.</span>
                        <div class="point-main">
                          <button v-if="pointQuote(point.point_id)" type="button" class="chapter-point-link" @click="openRequirementPoint(point)">
                            <span class="chapter-point-content">
                              <span class="chapter-point-title">{{ point.title }}</span>
                              <ElTag v-if="tierBadgeLabel(tierOf(point))" class="chapter-point-tier" :type="tierBadgeType(tierOf(point))" size="small" effect="plain" @click.stop>{{ tierBadgeLabel(tierOf(point)) }}</ElTag>
                            </span>
                          </button>
                          <span v-else class="chapter-point-content chapter-point-plain">
                            <span class="chapter-point-title">{{ point.title }}</span>
                            <ElTag v-if="tierBadgeLabel(tierOf(point))" class="chapter-point-tier" :type="tierBadgeType(tierOf(point))" size="small" effect="plain">{{ tierBadgeLabel(tierOf(point)) }}</ElTag>
                          </span>
                        </div>
                      </li>
                    </ul>
                  </section>

                  <section v-if="chapter.subsections.length" class="chapter-block">
                    <h5 class="chapter-label">{{ $t('common.bid.prepReport.outlineSubsectionsTitle') }}</h5>
                    <ol class="subsection-list">
                      <li v-for="(subsection, index) in chapter.subsections" :key="`${subsection}-${index}`">
                        <span class="subsection-no">{{ circledNumber(index + 1) }}</span>
                        <span class="subsection-text">{{ subsection }}</span>
                      </li>
                    </ol>
                  </section>

                  <p v-if="chapter.tierStat" class="chapter-tier-stat">{{ chapter.tierStat }}</p>

                  <p v-if="chapter.formula" class="chapter-formula">{{ chapter.formula }}</p>

                  <ul v-if="chapter.deductions.length" class="chapter-deductions">
                    <li v-for="(deduction, index) in chapter.deductions" :key="`${deduction}-${index}`">
                      <span class="item-no">{{ index + 1 }}.</span>
                      <span class="item-text">{{ deduction }}</span>
                    </li>
                  </ul>

                  <section v-if="chapter.materials.length" class="chapter-block">
                    <h5 class="chapter-label">{{ $t('common.bid.prepReport.outlineMaterialsTitle') }}</h5>
                    <ul class="chapter-materials">
                      <li v-for="(material, index) in chapter.materials" :key="`${material.name}-${index}`">
                        <span class="item-no">{{ index + 1 }}.</span>
                        <span class="chapter-material-name">{{ material.name }}</span>
                        <span v-if="materialMeta(material)" class="chapter-material-meta">{{ materialMeta(material) }}</span>
                      </li>
                    </ul>
                  </section>
                </div>
              </article>

              <article v-for="group in requirementGroups" :key="group.id" class="blueprint-chapter blueprint-group" :data-outline-id="group.id">
                <button type="button" class="chapter-head" :aria-expanded="isChapterOpen(group.id)" @click="toggleChapter(group.id)">
                  <span class="chapter-title">{{ group.title }}</span>
                  <span class="chapter-meta">
                  <span>{{ $t('common.bid.prepReport.groupPointsCount', { count: group.pointsCount }) }}</span>
                  <span v-if="group.materials.length">·</span>
                  <span v-if="group.materials.length">{{ $t('common.bid.prepReport.groupMaterialsCount', { count: group.materials.length }) }}</span>
                </span>
                  <FaSvgIcon class="chevron" icon="ep:arrow-down" />
                </button>
                <div v-if="isChapterOpen(group.id)" class="chapter-body">
                  <section v-if="group.requirementPoints.length" class="chapter-block">
                    <h5 class="chapter-label">{{ $t('common.bid.prepReport.requirementPointsTitle') }}</h5>
                    <ul class="chapter-points">
                      <li v-for="(point, index) in group.requirementPoints" :key="point.point_id">
                        <span class="item-no">{{ index + 1 }}.</span>
                        <div class="point-main">
                          <button v-if="pointQuote(point.point_id)" type="button" class="chapter-point-link" @click="openRequirementPoint(point)">
                            <span class="chapter-point-content">
                              <span class="chapter-point-title">{{ point.title }}</span>
                              <ElTag v-if="tierBadgeLabel(tierOf(point))" class="chapter-point-tier" :type="tierBadgeType(tierOf(point))" size="small" effect="plain" @click.stop>{{ tierBadgeLabel(tierOf(point)) }}</ElTag>
                            </span>
                          </button>
                          <span v-else class="chapter-point-content chapter-point-plain">
                            <span class="chapter-point-title">{{ point.title }}</span>
                            <ElTag v-if="tierBadgeLabel(tierOf(point))" class="chapter-point-tier" :type="tierBadgeType(tierOf(point))" size="small" effect="plain">{{ tierBadgeLabel(tierOf(point)) }}</ElTag>
                          </span>
                        </div>
                      </li>
                    </ul>
                  </section>

                  <section v-if="group.materials.length" class="chapter-block">
                    <h5 class="chapter-label">{{ $t('common.bid.prepReport.outlineMaterialsTitle') }}</h5>
                    <ul class="chapter-materials">
                      <li v-for="(material, index) in group.materials" :key="`${material.name}-${index}`">
                        <span class="item-no">{{ index + 1 }}.</span>
                        <span class="chapter-material-name">{{ material.name }}</span>
                        <span v-if="materialMeta(material)" class="chapter-material-meta">{{ materialMeta(material) }}</span>
                      </li>
                    </ul>
                  </section>
                </div>
              </article>
            </section>

            <!-- 附录：格式附件汇总成一行，按原文格式填写。 -->
            <footer v-if="formatAttachments.length" class="blueprint-appendix">
              {{ $t('common.bid.prepReport.appendixLine', { count: formatAttachments.length, titles: appendixTitles }) }} ·
              {{ $t('common.bid.prepReport.appendixByOriginal') }}
            </footer>

            <ElEmpty v-if="!writingLoading && !scoringChapters.length && !requirementGroups.length" :description="$t('common.bid.prepReport.writingEmpty')" />
          </div>
        </div>
      </div>
      <div v-else class="report-body">
        <aside class="info-pane">
          <header class="skeleton-head"><h3>{{ $t('common.bid.prepReport.basicInfoTitle') }}</h3></header>
          <div class="info-scroll">
            <div v-if="projectName || keyInfo.length" class="project-info">
              <p v-if="projectName" class="project-name">{{ projectName }}</p>
              <div v-if="keyInfo.length" class="key-info">
                <span v-for="entry in keyInfo" :key="entry.key">{{ entry.label }}<strong>{{ entry.value }}</strong></span>
              </div>
            </div>
            <p v-if="summary" class="report-meta">
              {{ $t('common.bid.prepReport.batchMeta', { succeeded: summary.meta.batch.succeeded, total: summary.meta.batch.total }) }}
              · {{ $t('common.bid.prepReport.itemMeta', { count: summary.meta.item_count }) }}
              · {{ $t('common.bid.prepReport.entityMeta', { count: summary.meta.entity_count }) }}
            </p>
      <section v-if="summary" class="decision">
        <div class="decision-main">
          <div class="decision-label"><strong>{{ $t('common.bid.prepReport.decision') }}</strong><span>{{ $t('common.bid.prepReport.decisionHint') }}</span></div>
          <div class="decision-content">
            <div class="stats">
              <div class="stat"><span>{{ $t('common.bid.prepReport.itemCount') }}</span><strong>{{ summary.metrics.item_count }}</strong></div>
              <div class="stat"><span>{{ $t('common.bid.prepReport.markerCount') }}</span><strong>{{ summary.metrics.marker_count }}</strong></div>
              <div class="stat attention"><span>{{ $t('common.bid.prepReport.attentionCount') }}</span><strong>{{ summary.metrics.attention_count }}</strong></div>
              <div class="stat"><span>{{ $t('common.bid.prepReport.scoreTotal') }}</span><strong>{{ summary.metrics.score_total || '—' }}<small v-if="summary.metrics.score_total"> {{ $t('common.bid.prepReport.points') }}</small></strong></div>
            </div>
          </div>
        </div>
        <div class="gate-row">
          <ElTag type="danger" effect="light">{{ $t('common.bid.prepReport.qualificationGate', { count: summary.metrics.qualification_count }) }}</ElTag>
          <ElTag type="danger" effect="light">{{ $t('common.bid.prepReport.substantiveGate', { count: summary.metrics.substantive_count }) }}</ElTag>
        </div>
        <button class="hints-toggle" :aria-expanded="hintsOpen" @click="hintsOpen = !hintsOpen">
          <FaSvgIcon icon="ri:information-line" />{{ $t('common.bid.prepReport.reviewHints') }}<span>{{ summary.review_hints.length }}</span><FaSvgIcon class="chevron" icon="ep:arrow-down" />
        </button>
        <div v-if="hintsOpen" class="hints-grid">
          <div v-for="hint in summary.review_hints" :key="hint.title"><strong>{{ hint.title }}</strong>{{ hint.detail }}</div>
        </div>
      </section>
          </div>
        </aside>
        <aside class="skeleton-pane">
          <header class="skeleton-head"><h3>{{ $t('common.bid.prepReport.skeletonTitle') }}</h3><p>{{ $t('common.bid.prepReport.skeletonSummary', { chapters: skeleton?.stats.chapter_count ?? 0, entities: skeleton?.stats.entity_count ?? 0 }) }}</p></header>
          <ElAlert v-if="skeleton?.degraded" :title="skeleton.degraded_hint || ''" type="info" :closable="false" />
          <section v-if="documentChapters.length" class="doc-structure">
            <header class="doc-structure-head">
              <button class="doc-structure-toggle" :aria-expanded="docStructureOpen" @click="docStructureOpen = !docStructureOpen">
                <FaSvgIcon icon="ri:book-open-line" />
                <strong>{{ $t('common.bid.prepReport.documentStructure') }}</strong>
                <span class="doc-structure-count">{{ documentChapters.length }}</span>
                <FaSvgIcon class="chevron" icon="ep:arrow-down" />
              </button>
              <p>{{ $t('common.bid.prepReport.documentStructureHint') }}</p>
            </header>
            <div v-if="docStructureOpen" class="doc-structure-list">
              <article v-for="chapter in documentChapters" :key="chapter.node_id" class="doc-chapter" :class="{ 'doc-chapter-toc': chapter.meta.completed_from_toc }">
                <div class="doc-chapter-head">
                  <span class="doc-chapter-no">{{ $t('common.bid.prepReport.documentChapterBadge', { no: chapter.meta.chapter_no }) }}</span>
                  <div class="doc-chapter-copy">
                    <strong>{{ chapter.title }}</strong>
                    <small>
                      <span>{{ $t('common.bid.prepReport.documentSectionCount', { count: chapter.meta.section_count }) }}</span>
                      <span v-if="chapterHasRange(chapter)">{{ $t('common.bid.prepReport.documentOrdinalRange', { start: chapter.meta.start_ordinal, end: chapter.meta.end_ordinal }) }}</span>
                    </small>
                  </div>
                  <ElTag class="doc-chapter-tag" :type="chapter.meta.completed_from_toc ? 'warning' : 'success'" size="small" effect="plain" :title="chapter.meta.completed_from_toc ? $t('common.bid.prepReport.documentChapterTocNote') : undefined">
                    {{ chapter.meta.completed_from_toc ? $t('common.bid.prepReport.documentChapterToc') : $t('common.bid.prepReport.documentChapterBody') }}
                  </ElTag>
                </div>
                <p v-if="chapter.meta.completed_from_toc" class="doc-chapter-note">{{ $t('common.bid.prepReport.documentChapterTocNote') }}</p>
                <button v-if="chapter.children.length" class="doc-children-toggle" :aria-expanded="chapterChildrenOpen[chapter.node_id] === true" @click="toggleChapterChildren(chapter.node_id)">
                  {{ $t('common.bid.prepReport.documentChildrenToggle') }} ({{ chapter.children.length }})
                  <FaSvgIcon class="chevron" icon="ep:arrow-down" />
                </button>
                <ul v-if="chapter.children.length && chapterChildrenOpen[chapter.node_id] === true" class="doc-chapter-children">
                  <li v-for="child in chapter.children" :key="child.node_id">{{ child.title }}</li>
                </ul>
              </article>
            </div>
          </section>
          <nav class="tree" :aria-label="$t('common.bid.prepReport.skeletonNav')">
            <template v-for="node in visibleRoots" :key="node.node_id"><TreeBranch :node="node" :selected-id="selectedId" @select="selectNode" /></template>
          </nav>
        </aside>
        <main v-loading="chainLoading" class="detail-pane" :aria-busy="chainLoading">
          <header class="skeleton-head detail-pane-head"><h3>{{ $t('common.bid.prepReport.detailTitle') }}</h3></header>
          <template v-if="chain">
            <header class="detail-head">
              <div class="detail-title"><h3>{{ chain.node.title }}</h3><ElTag size="small" effect="plain">{{ nodeKindLabel(chain.node) }}</ElTag><ElTag v-if="chain.node.entity?.title_source" size="small" effect="plain">{{ titleSourceLabel(chain.node.entity.title_source) }}</ElTag><ElTag v-if="chain.node.entity?.placeholder === true" type="info" size="small">模板占位（不涉及）</ElTag><ElTag v-if="chain.node.counts.pending_mandatory" type="danger" size="small">{{ $t('common.bid.prepReport.mustBadge', { count: chain.node.counts.pending_mandatory }) }}</ElTag><ElTag v-else-if="chain.node.counts.pending_doubt" type="warning" size="small">{{ $t('common.bid.prepReport.doubtBadge', { count: chain.node.counts.pending_doubt }) }}</ElTag></div>
              <p v-if="chain.node.entity?.needs_review === true && chain.node.entity.title_reason" class="entity-title-reason">{{ chain.node.entity.title_reason }}</p>
              <div class="minimap"><span>{{ $t('common.bid.prepReport.stageRequirement') }}</span><span>→</span><span>{{ $t('common.bid.prepReport.stageResponse') }}</span><span>→</span><span>{{ $t('common.bid.prepReport.stageMaterials') }}</span><span>→</span><span>{{ $t('common.bid.prepReport.stageLocation') }}</span></div>
            </header>
            <div class="detail-scroll">
              <section class="stage">
                <span class="step">01</span><div class="stage-content"><div class="stage-heading"><h4>{{ $t('common.bid.prepReport.stageRequirement') }}</h4></div>
                  <article v-for="(requirement, index) in chain.requirements" :key="requirement.point_id" class="stage-card requirement-card">
                    <div class="requirement-text">{{ requirement.text }}<ElTag v-if="requirement.category === 'qualification'" type="danger" size="small">{{ $t('common.bid.prepReport.qualification') }}</ElTag><ElTag v-else-if="requirement.category === 'substantive'" type="warning" size="small">{{ $t('common.bid.prepReport.substantive') }}</ElTag></div>
                    <button v-for="(quote, quoteIndex) in requirement.quotes" :key="quoteIndex" class="citation" @click="openSource(quote.quote, quote.anchor, false)">{{ quote.quote }} <span>{{ anchorLabel(quote.anchor) }} · {{ $t('common.bid.prepReport.clickSource') }}</span></button>
                    <ElAlert v-if="requirement.materials_hint" :title="$t('common.bid.prepReport.materialsHint')" type="info" :closable="false" />
                  </article>
                  <p v-if="!chain.requirements.length" class="empty-note">{{ $t('common.bid.prepReport.noRequirements') }}</p>
                </div>
              </section>

              <section class="stage">
                <span class="step">02</span><div class="stage-content"><div class="stage-heading"><h4>{{ $t('common.bid.prepReport.stageResponse') }}</h4></div>
                  <div class="review-groups">
                    <section class="review-group mandatory-group">
                      <header class="group-head"><button :aria-expanded="groupsOpen.mandatory" @click="groupsOpen.mandatory = !groupsOpen.mandatory">{{ $t('common.bid.prepReport.mandatoryGroup') }} ({{ mandatoryRows.length }})</button></header>
                      <div v-if="groupsOpen.mandatory" class="response-list">
                        <button v-for="row in mandatoryRows" :key="row.item_ref" class="response-row" @click="openSource(row.quote || row.text, row.anchor, row)">
                          <span class="response-mark">{{ row.confirmed ? '✓' : '!' }}</span><span class="response-text">{{ row.text }}<small v-if="row.confirmed">{{ $t('common.bid.prepReport.confirmedAt', { time: formatTime(row.confirmed_at) }) }}</small></span><ElTag :type="row.confirmed ? 'success' : 'danger'" size="small">{{ row.confirmed ? $t('common.bid.prepReport.confirmed') : $t('common.bid.prepReport.mustReview') }}</ElTag>
                        </button>
                        <div v-if="!mandatoryRows.length" class="group-empty">{{ $t('common.bid.prepReport.allMandatoryConfirmed') }}</div>
                      </div>
                      <p class="group-subtitle">{{ $t('common.bid.prepReport.mandatorySubtitle') }}</p>
                    </section>
                    <section class="review-group doubt-group">
                      <header class="group-head"><button :aria-expanded="groupsOpen.doubt" @click="groupsOpen.doubt = !groupsOpen.doubt">{{ $t('common.bid.prepReport.doubtGroup') }} ({{ chain.node.counts.pending_doubt }})</button><ElButton v-if="chain.node.counts.pending_doubt" text type="warning" :loading="batchLoading" @click="batchConfirm">{{ $t('common.bid.prepReport.batchConfirm', { count: chain.node.counts.pending_doubt }) }}</ElButton></header>
                      <div v-if="groupsOpen.doubt" class="response-list">
                        <button v-for="row in doubtRows" :key="row.item_ref" class="response-row" @click="openSource(row.quote || row.text, row.anchor, row)">
                          <span class="response-mark">{{ row.confirmed ? '✓' : '?' }}</span><span class="response-text">{{ row.text }}<small v-if="row.confirmed">{{ $t('common.bid.prepReport.confirmedAt', { time: formatTime(row.confirmed_at) }) }}</small></span><ElTag :type="row.confirmed ? 'success' : 'warning'" size="small">{{ row.confirmed ? $t('common.bid.prepReport.confirmed') : $t('common.bid.prepReport.doubt') }}</ElTag>
                        </button>
                        <div v-if="!doubtRows.length" class="group-empty">{{ $t('common.bid.prepReport.noDoubts') }}</div>
                      </div>
                    </section>
                    <section class="auto-group"><button class="auto-toggle" :aria-expanded="groupsOpen.pre_cleared" @click="groupsOpen.pre_cleared = !groupsOpen.pre_cleared">{{ $t('common.bid.prepReport.preClearedGroup', { count: preClearedRows.length }) }} <span>{{ $t('common.bid.prepReport.preClearedDescription') }}</span><FaSvgIcon icon="ep:arrow-down" /></button><div v-if="groupsOpen.pre_cleared" class="response-list"><div v-for="row in preClearedRows" :key="row.item_ref" class="response-row readonly"><span class="response-mark">✓</span><span class="response-text">{{ row.text }}</span><ElTag type="success" size="small">{{ $t('common.bid.prepReport.preCleared') }}</ElTag></div></div></section>
                  </div>
                </div>
              </section>

              <section class="stage">
                <span class="step">03</span><div class="stage-content"><div class="stage-heading"><h4>{{ $t('common.bid.prepReport.stageMaterials') }}</h4></div>
                  <div v-if="chain.materials.length" class="materials-list"><article v-for="(material, index) in chain.materials" :key="`${material.point_id}-${index}`" class="material-card"><div><strong>{{ material.name }}</strong><button class="citation" @click="openSource(material.quote, material.anchor, false)">{{ truncate(material.quote) }} · {{ anchorLabel(material.anchor) }}</button></div><ElTag type="info" size="small">{{ $t('common.bid.prepReport.unmatched') }}</ElTag></article></div><p v-else class="empty-note">{{ $t('common.bid.prepReport.noMaterials') }}</p>
                </div>
              </section>

              <section class="stage">
                <span class="step">04</span><div class="stage-content"><div class="stage-heading"><h4>{{ $t('common.bid.prepReport.stageLocation') }}</h4></div><div class="location-card"><div class="section-chips"><ElTag v-for="section in chain.location.response_sections" :key="section" effect="plain">{{ section }}</ElTag></div><p>{{ $t('common.bid.prepReport.suggestedLocation', { target: chain.location.target || chain.node.title }) }}</p><table v-if="chain.location.score_factors.length" class="factor-table"><thead><tr><th>{{ $t('common.bid.prepReport.dimension') }}</th><th>{{ $t('common.bid.prepReport.points') }}</th><th>{{ $t('common.bid.prepReport.criteria') }}</th></tr></thead><tbody><tr v-for="factor in chain.location.score_factors" :key="factor.row_node_id"><td>{{ factor.dimension }}</td><td>{{ factor.points }}</td><td>{{ factor.criteria }}</td></tr></tbody></table></div></div>
              </section>
              <section v-if="chain.node.entity" class="preview-section"><header><strong>{{ $t('common.bid.prepReport.keepOriginal') }}</strong><span>{{ chain.node.entity.kind === 'scoring_table' ? $t('common.bid.prepReport.factorSummary', { count: chain.node.entity.score_factors.length, points: scoreTotal }) : $t('common.bid.prepReport.originalRows', { count: chain.node.entity.rows.length }) }}</span></header>
                <table v-if="chain.node.entity.kind !== 'letter'" class="factor-table"><thead><tr><th v-for="(heading, i) in chain.node.entity.header" :key="i">{{ heading }}</th></tr></thead><tbody><tr v-for="row in chain.node.entity.rows" :key="row.node_id"><td v-for="(cell, i) in row.cells" :key="i">{{ cell }}</td></tr></tbody></table>
                <table v-else class="factor-table"><tbody><tr v-for="row in chain.node.entity.rows" :key="row.node_id"><th>{{ row.cells[0] }}</th><td>{{ row.cells.slice(1).join(' / ') }}</td></tr></tbody></table>
              </section>
            </div>
          </template>
          <ElEmpty v-else-if="!loading && !chainLoading" :description="$t('common.bid.prepReport.selectNode')" />
        </main>
      </div>
      <footer class="report-footer"><ElTag :type="pendingTotal ? 'warning' : 'success'">{{ $t('common.bid.prepReport.pendingTotal', { count: pendingTotal }) }}</ElTag><ElButton type="primary" @click="visible = false">{{ $t('common.bid.prepReport.enterChecklist') }}</ElButton></footer>

      <div v-if="source" class="drawer-layer">
        <button class="drawer-shade" :aria-label="$t('common.bid.prepReport.closeSource')" @click="closeSource" />
        <aside class="source-drawer" role="dialog" aria-modal="true">
          <header><div><h3>{{ $t('common.bid.prepReport.sourceTitle') }}</h3><p>{{ source.anchor?.heading_path }}</p></div><ElButton text circle :aria-label="$t('common.bid.prepReport.closeSource')" @click="closeSource"><FaSvgIcon icon="ri:close-line" /></ElButton></header>
          <div class="source-scroll"><article class="source-paper"><p v-for="(quote, index) in source.quotes" :key="index" :class="{ highlighted: quote === source.highlight }">{{ quote }}</p></article></div>
          <div class="source-location">{{ anchorLabel(source.anchor) }} · {{ source.anchor?.heading_path }}</div>
          <footer v-if="source.row && !source.row.confirmed" class="confirm-bar"><p>{{ $t('common.bid.prepReport.confirming', { text: truncate(source.row.text) }) }}</p><ElButton type="primary" :loading="confirmLoading" @click="confirmRow">{{ $t('common.bid.prepReport.confirmReview') }}</ElButton></footer>
        </aside>
      </div>
    </div>
    <ElDialog v-if="legacyVisible" v-model="legacyVisible" class="bid-legacy-results-dialog" :title="$t('common.bid.prepReport.legacyTitle')" width="calc(100vw - 32px)" destroy-on-close append-to-body>
      <div class="bid-legacy-results-dialog__content">
        <BidLegacyReportView v-if="props.snapshotId != null" :key="String(props.snapshotId)" :snapshot-id="props.snapshotId" />
      </div>
    </ElDialog>
  </FaDialog>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, nextTick, onBeforeUnmount, reactive, ref, watch, type VNode } from "vue";
import { ElAlert, ElButton, ElDialog, ElEmpty, ElIcon, ElTag, ElMessage } from "element-plus";
import { useI18n } from "vue-i18n";
import PrepReportAPI, { type Anchor, type ChainResponse, type DocumentChapter, type OutlineGap, type OutlineMaterial, type OutlineRequirementPoint, type OutlineSection, type RequirementTier, type ResponseRow, type ScoringNature, type ScoringRule, type ScoringSummary, type SkeletonNode, type SkeletonResponse, type Summary, type WritingChecklistResponse, type WritingChecklistSection } from "@/api/module_bid/prepReport";
import BidLegacyReportView from "./BidLegacyReportView.vue";
import { PREP_REPORT_REVIEW_ENTRIES } from "./prepReportFlags";

defineOptions({ name: "BidPrepReportDialog" });
const props = defineProps<{ modelValue: boolean; snapshotId: number | null }>();
const emit = defineEmits<{ "update:modelValue": [value: boolean]; close: [] }>();
const { t } = useI18n();
const visible = computed({ get: () => props.modelValue, set: (value: boolean) => { emit("update:modelValue", value); if (!value) emit("close"); } });
const loading = ref(false);
const chainLoading = ref(false);
const legacyVisible = ref(false);
const error = ref("");
const summary = ref<Summary | null>(null);
const skeleton = ref<SkeletonResponse | null>(null);
const chain = ref<ChainResponse | null>(null);
const selectedId = ref("");
const hintsOpen = ref(false);
const docStructureOpen = ref(true);
const chapterChildrenOpen = reactive<Record<string, boolean>>({});
const groupsOpen = reactive({ mandatory: true, doubt: true, pre_cleared: false });
const source = ref<{ quotes: string[]; highlight: string; anchor?: Anchor | null; row: ResponseRow | null } | null>(null);
const confirmLoading = ref(false);
const batchLoading = ref(false);
/** 视图模式：默认写作清单，复核视图保留原三栏链路。 */
const viewMode = ref<"writing" | "review">("writing");
const writing = ref<WritingChecklistResponse | null>(null);
const writingLoading = ref(false);
const writingError = ref("");
/** 写作视图滚动容器：报警条点击后按章节 id 定位。 */
const writingScrollRef = ref<HTMLElement | null>(null);
let escapeHandler: ((event: KeyboardEvent) => void) | undefined;
let requestToken = 0;
let writingToken = 0;

const projectName = computed(() => summary.value?.basic_info?.project_name || "");
const visibleRoots = computed(() => (skeleton.value?.nodes ?? []).filter((node) => node.kind !== "unassigned" || (node.meta.point_count ?? 0) > 0));
const documentChapters = computed<DocumentChapter[]>(() =>
  (skeleton.value?.document_chapters ?? []).map((chapter) => ({
    ...chapter,
    children: Array.isArray(chapter.children) ? chapter.children : [],
  }))
);
const keyInfo = computed(() => {
  const info = summary.value?.basic_info;
  if (!info) return [];
  return ([{ key: "budget", label: t("common.bid.prepReport.budget") }, { key: "deadline", label: t("common.bid.prepReport.deadline") }, { key: "bond", label: t("common.bid.prepReport.bond") }] as const)
    .flatMap(({ key, label }) => typeof info[key] === "string" && info[key] ? [{ key, label, value: info[key] as string }] : []);
});
const mandatoryRows = computed(() => chain.value?.responses.filter((row) => row.tier === "mandatory") ?? []);
const doubtRows = computed(() => chain.value?.responses.filter((row) => row.tier === "doubt") ?? []);
const preClearedRows = computed(() => chain.value?.responses.filter((row) => row.tier === "pre_cleared") ?? []);
const scoreTotal = computed(() => chain.value?.node.entity?.score_factors.reduce((sum, factor) => sum + factor.points, 0) ?? 0);
function pendingIn(nodes: SkeletonNode[]): number {
  return nodes.reduce((sum, node) => sum + (node.counts?.pending_mandatory ?? 0) + (node.counts?.pending_doubt ?? 0) + pendingIn(node.children ?? []), 0);
}
const pendingTotal = computed(() => pendingIn(skeleton.value?.nodes ?? []));

/* ---------- 写作视图：标书施工图 ---------- */
/** 圈号：①②③…，超过 20 个退化为普通数字。 */
const CIRCLED_NUMBERS = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩", "⑪", "⑫", "⑬", "⑭", "⑮", "⑯", "⑰", "⑱", "⑲", "⑳"];
function circledNumber(index: number): string {
  return CIRCLED_NUMBERS[index - 1] ?? String(index);
}
const writingProjectName = computed(() => writing.value?.project_name || summary.value?.basic_info?.project_name || "");
/** 报警条：默认收起，展开后逐条列出缺口。 */
const alarmOpen = ref(false);
const gaps = computed<OutlineGap[]>(() => writing.value?.gaps ?? []);
const redGapCount = computed(() => gaps.value.filter((gap) => gap.level === "red").length);
const yellowGapCount = computed(() => gaps.value.filter((gap) => gap.level === "yellow").length);

/* ---------- 写作视图：投标关键信息卡 ---------- */
/** basic_info 字段 → 文案键；未登记的字段直接显示原字段名，保证「全字段」不漏（项目名由标题行承担）。 */
const BASIC_INFO_LABELS: Record<string, string> = {
  budget: "budget",
  price_cap: "keyInfoPriceCap",
  deadline: "deadline",
  bond: "bond",
  opening_time: "keyInfoOpeningTime",
  opening_location: "keyInfoOpeningLocation",
  submission_method: "keyInfoSubmissionMethod",
  validity: "keyInfoValidity",
  copies: "keyInfoCopies",
  contact: "keyInfoContact",
};
const keyInfoEntries = computed(() => {
  const info = writing.value?.basic_info ?? {};
  const entries: Array<{ key: string; label: string; value: string }> = [];
  for (const [key, value] of Object.entries(info)) {
    if (key === "project_name" || typeof value !== "string" || !value.trim()) continue;
    const labelKey = BASIC_INFO_LABELS[key];
    entries.push({ key, label: labelKey ? t(`common.bid.prepReport.${labelKey}`) : key, value });
  }
  return entries;
});
/** 距投标截止的天数：开标时间优先，没有就退回截止时间；到点当天记 0 天。 */
function daysUntil(value: string): number | null {
  const raw = value.trim();
  if (!raw) return null;
  let parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) parsed = new Date(raw.replace(/-/g, "/"));
  if (Number.isNaN(parsed.getTime())) return null;
  return Math.ceil((parsed.getTime() - Date.now()) / 86400000);
}
const countdown = computed(() => {
  const info = writing.value?.basic_info ?? {};
  const days = daysUntil(info.opening_time || info.deadline || "");
  if (days === null) return null;
  const label = days > 0
    ? t("common.bid.prepReport.countdownDays", { days })
    : days === 0
      ? t("common.bid.prepReport.countdownToday")
      : t("common.bid.prepReport.countdownPassed", { days: Math.abs(days) });
  return { days, urgent: days <= 7, label };
});
/** 评分总览：旧快照没有评分规则时后端不下发该键。 */
const scoringSummary = computed<ScoringSummary | null>(() => writing.value?.scoring_summary ?? null);
/** 大纲：评分办法镜像 + 格式附件 + 要求分组；旧快照可能一条都没有。 */
const outlineSections = computed<OutlineSection[]>(() => writing.value?.outline?.sections ?? []);
function natureLabel(nature: ScoringNature | null): string {
  if (nature === "objective") return t("common.bid.prepReport.natureObjective");
  if (nature === "subjective") return t("common.bid.prepReport.natureSubjective");
  return "";
}
/** 档位：优先取大纲自带的 tier，旧快照没有 tier 时退回 tiers 映射。 */
function tierOf(point: OutlineRequirementPoint): RequirementTier | null {
  return point.tier ?? writing.value?.tiers?.[point.point_id] ?? null;
}
/** 材料后缀：形式 · 时点，两者都没有就不显示。 */
function materialMeta(material: OutlineMaterial): string {
  return [material.form, material.when].map((value) => (value ?? "").trim()).filter(Boolean).join(" · ");
}
/** 要求条目 → 原文引文：大纲里的要求点不带引文，按 point_id 从写作清单的 points 里回查。 */
const pointQuotes = computed<Map<string, { quote: string; anchor?: Anchor | null }>>(() => {
  const map = new Map<string, { quote: string; anchor?: Anchor | null }>();
  const walk = (sections: WritingChecklistSection[]) => {
    for (const section of sections) {
      for (const point of section.points ?? []) {
        const quote = point.quotes?.[0];
        if (quote && !map.has(point.point_id)) map.set(point.point_id, { quote: quote.quote, anchor: quote.anchor ?? null });
      }
      if (section.children?.length) walk(section.children);
    }
  };
  walk(writing.value?.sections ?? []);
  return map;
});
/** 要求条目的原文引文：有引文才可回查，否则渲染为纯文本。 */
function pointQuote(pointId: string): { quote: string; anchor?: Anchor | null } | undefined {
  return pointQuotes.value.get(pointId);
}
/** 点击要求条目：打开原文对照侧栏。 */
function openRequirementPoint(point: OutlineRequirementPoint) {
  const quote = pointQuote(point.point_id);
  if (!quote) return;
  openSource(quote.quote, quote.anchor ?? null);
}
/** 档位徽标文案：只标关键/重要，一般与缺省不显示。 */
function tierBadgeLabel(tier: RequirementTier | null): string {
  if (tier === "critical") return t("common.bid.prepReport.tierBadgeCritical");
  if (tier === "important") return t("common.bid.prepReport.tierBadgeImportant");
  return "";
}
/** 档位徽标语义色：关键=危险，重要=警告。 */
function tierBadgeType(tier: RequirementTier | null): "danger" | "warning" {
  return tier === "critical" ? "danger" : "warning";
}
interface BlueprintChapter {
  id: string;
  no: string;
  title: string;
  points: number | null;
  nature: ScoringNature | null;
  requirementPoints: OutlineRequirementPoint[];
  subsections: string[];
  tierStat: string;
  formula: string | null;
  deductions: string[];
  materials: OutlineMaterial[];
}
/** 大纲章节 id 形如 rule:{n}（1 起），对应评分总览里的第 n 条规则。 */
function chapterRule(section: OutlineSection): ScoringRule | null {
  const match = /^rule:(\d+)$/.exec(section.id);
  if (!match) return null;
  return scoringSummary.value?.rules[Number(match[1]) - 1] ?? null;
}
/** 评分办法公式：客观章按公式计分（如报价）。 */
function chapterFormula(section: OutlineSection): string | null {
  return chapterRule(section)?.formula ?? null;
}
/** 扣分规则：客观章的要求走应答表，扣分口径就是这章的写作指引（如 ▲7项每项扣3分）。 */
function chapterDeductions(section: OutlineSection): string[] {
  return chapterRule(section)?.deduction_rules ?? [];
}
/** 档位统计：关键 / 重要 / 一般 各多少条；全为 0 时不显示这一行。 */
function chapterTierStat(section: OutlineSection): string {
  const counts = { critical: 0, important: 0, normal: 0 };
  for (const point of section.requirement_points ?? []) {
    const tier = tierOf(point);
    if (tier) counts[tier] += 1;
  }
  const parts: string[] = [];
  if (counts.critical) parts.push(t("common.bid.prepReport.tierStatKey", { count: counts.critical }));
  if (counts.important) parts.push(t("common.bid.prepReport.tierStatImportant", { count: counts.important }));
  if (counts.normal) parts.push(t("common.bid.prepReport.tierStatNormal", { count: counts.normal }));
  return parts.join(" · ");
}
/** 评分章节：按分值从高到低排序，同分保持大纲原顺序。 */
const scoringChapters = computed<BlueprintChapter[]>(() => {
  const sections = outlineSections.value
    .map((section, index) => ({ section, index }))
    .filter((item) => item.section.source === "scoring_rule")
    .sort((a, b) => {
      const diff = (b.section.points_total ?? 0) - (a.section.points_total ?? 0);
      return diff !== 0 ? diff : a.index - b.index;
    });
  return sections.map((item, position) => {
    const section = item.section;
    return {
      id: section.id,
      no: `${position + 1}.`,
      title: section.title,
      points: section.points_total ?? null,
      nature: section.nature,
      requirementPoints: section.requirement_points ?? [],
      subsections: section.required_subsections ?? [],
      tierStat: chapterTierStat(section),
      formula: chapterFormula(section),
      deductions: chapterDeductions(section),
      materials: section.materials ?? [],
    };
  });
});
interface BlueprintGroup {
  id: string;
  title: string;
  requirementPoints: OutlineRequirementPoint[];
  pointsCount: number;
  materials: OutlineMaterial[];
}
/** 非评分分组：要求分组章节，按大纲原顺序排在评分章节之后。 */
const requirementGroups = computed<BlueprintGroup[]>(() =>
  outlineSections.value
    .filter((section) => section.source === "requirement_group")
    .map((section) => {
      // 标题行的「N 条」与卡内列表同源，永远一致。
      const requirementPoints = section.requirement_points ?? [];
      return {
        id: section.id,
        title: section.title,
        requirementPoints,
        pointsCount: requirementPoints.length,
        materials: section.materials ?? [],
      };
    }),
);
/** 章节卡折叠：默认全部收起，展开的章节 id 记在集合里（空集 = 全收起），不持久化。 */
const openChapterIds = ref<Set<string>>(new Set());

function isChapterOpen(id: string) {
  return openChapterIds.value.has(id);
}

function toggleChapter(id: string) {
  const next = new Set(openChapterIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  openChapterIds.value = next;
}

/** 弹窗重开或写作数据重载后，全部回到默认收起。 */
function resetChapterOpen() {
  openChapterIds.value = new Set();
}

/** 格式附件：汇总成一行附在文末，不单独成章。 */
const formatAttachments = computed<OutlineSection[]>(() => outlineSections.value.filter((section) => section.source === "format_attachment"));
const appendixTitles = computed(() => formatAttachments.value.map((section) => section.title).filter(Boolean).join("、"));
/** 报警条点条目：跳到对应章节；目标章节收起时先展开，用户才看得见正文。 */
async function jumpToSection(sectionId: string) {
  if (!isChapterOpen(sectionId)) {
    toggleChapter(sectionId);
    await nextTick();
  }
  const target = writingScrollRef.value?.querySelector<HTMLElement>(`[data-outline-id="${sectionId}"]`);
  if (!target || typeof target.scrollIntoView !== "function") return;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
}
function setViewMode(mode: "writing" | "review") {
  viewMode.value = mode;
  if (mode === "writing" && !writing.value && !writingLoading.value) void loadWriting();
}
async function loadWriting() {
  if (!props.snapshotId) return;
  const token = ++writingToken;
  writingLoading.value = true;
  try {
    const result = await PrepReportAPI.writingChecklist(props.snapshotId);
    if (token !== writingToken) return;
    writing.value = result.data.data;
    writingError.value = "";
    resetChapterOpen();
  } catch (caught) {
    if (token !== writingToken) return;
    writingError.value = caught instanceof Error ? caught.message : t("common.bid.prepReport.loadError");
  } finally {
    if (token === writingToken) writingLoading.value = false;
  }
}
function reloadWriting() {
  void loadWriting();
}

function chapterHasRange(chapter: DocumentChapter): boolean {
  const start = chapter.meta.start_ordinal;
  const end = chapter.meta.end_ordinal;
  if (start === null || start === undefined) return false;
  return end !== null && end !== undefined;
}
function toggleChapterChildren(nodeId: string) {
  chapterChildrenOpen[nodeId] = chapterChildrenOpen[nodeId] !== true;
}

async function loadAll() {
  if (!props.snapshotId) return;
  const token = ++requestToken;
  loading.value = true;
  error.value = "";
  void loadWriting();
  try {
    const [summaryResult, skeletonResult] = await Promise.all([PrepReportAPI.summary(props.snapshotId), PrepReportAPI.skeleton(props.snapshotId)]);
    if (token !== requestToken) return;
    summary.value = summaryResult.data.data;
    skeleton.value = skeletonResult.data.data;
    if (!selectedId.value || !flatten(skeleton.value.nodes).some((node) => node.node_id === selectedId.value)) {
      const first = flatten(skeleton.value.nodes).find((node) => node.kind === "letter" || node.kind === "table" || node.kind === "unassigned");
      if (first) await selectNode(first);
    } else await loadChain(selectedId.value, token);
  } catch (caught) {
    if (token === requestToken) error.value = caught instanceof Error ? caught.message : t("common.bid.prepReport.loadError");
  } finally {
    if (token === requestToken) loading.value = false;
  }
}
function flatten(nodes: SkeletonNode[]): SkeletonNode[] { return nodes.flatMap((node) => [node, ...flatten(node.children ?? [])]); }
async function loadChain(nodeId: string, token = requestToken) {
  if (!props.snapshotId) return;
  chainLoading.value = true;
  try {
    const result = await PrepReportAPI.chain(props.snapshotId, nodeId);
    if (token === requestToken && selectedId.value === nodeId) chain.value = result.data.data;
  } finally {
    if (token === requestToken && selectedId.value === nodeId) chainLoading.value = false;
  }
}
async function selectNode(node: SkeletonNode) {
  if (node.kind === "materials_bucket") return;
  selectedId.value = node.node_id;
  chain.value = null;
  const token = requestToken;
  try { await loadChain(node.node_id, token); } catch (caught) { error.value = caught instanceof Error ? caught.message : t("common.bid.prepReport.loadError"); }
}
function nodeKindLabel(node: ChainResponse["node"]) {
  if (node.kind === "letter") return t("common.bid.prepReport.letterKind", { count: node.meta.row_count ?? 0 });
  if (node.kind === "table") return t("common.bid.prepReport.tableKind", { count: node.meta.factor_count ?? 0, points: node.meta.points_total ?? 0 });
  if (node.kind === "chapter" || node.kind === "section") return t("common.bid.prepReport.chapterKind");
  if (node.kind === "unassigned") return t("common.bid.prepReport.unassignedKind");
  if (node.kind === "toc") return "目录";
  if (node.kind === "materials_bucket") return "证明材料";
  return node.kind === "letter" || node.kind === "table" ? t("common.bid.prepReport.materialKind") : node.kind;
}
function titleSourceLabel(source: string) {
  return ({ anchor: "锚标题", preceding_heading: "前文标题", header: "表头回退", inherited: "继承表头" } as Record<string, string>)[source] ?? source;
}
function anchorLabel(anchor?: Anchor | null) { return `${anchor?.page ? `P${anchor.page}` : ""}${anchor?.heading_path ? ` · ${anchor.heading_path}` : ""}`; }
function truncate(value: string, limit = 100) { return value.length > limit ? `${value.slice(0, limit)}…` : value; }
function formatTime(value?: string | null) { return value ? new Date(value).toLocaleString() : ""; }
function openSource(quote: string, anchor?: Anchor | null, row: ResponseRow | false = false) {
  source.value = { quotes: [quote || row && row.text || ""], highlight: quote || row && row.text || "", anchor, row: row || null };
  installEscape();
}
function installEscape() {
  escapeHandler = (event: KeyboardEvent) => { if (event.key === "Escape" && source.value) { event.stopImmediatePropagation(); event.preventDefault(); closeSource(); } };
  window.addEventListener("keydown", escapeHandler, true);
}
function closeSource() {
  source.value = null;
  if (escapeHandler) window.removeEventListener("keydown", escapeHandler, true);
  escapeHandler = undefined;
}
async function confirmRow() {
  if (!source.value?.row || !props.snapshotId) return;
  const row = source.value.row;
  confirmLoading.value = true;
  try {
    const result = await PrepReportAPI.confirm(props.snapshotId, row.item_ref, row.tier as "mandatory" | "doubt");
    closeSource();
    await refreshAfterConfirm();
  } catch (caught) { ElMessage.error(caught instanceof Error ? caught.message : t("common.bid.prepReport.confirmError")); }
  finally { confirmLoading.value = false; }
}
async function batchConfirm() {
  if (!props.snapshotId || !selectedId.value) return;
  batchLoading.value = true;
  try { await PrepReportAPI.batchConfirmDoubts(props.snapshotId, selectedId.value); await refreshAfterConfirm(); }
  catch (caught) { ElMessage.error(caught instanceof Error ? caught.message : t("common.bid.prepReport.confirmError")); }
  finally { batchLoading.value = false; }
}
async function refreshAfterConfirm() {
  if (!props.snapshotId) return;
  const token = ++requestToken;
  const [treeResult] = await Promise.all([PrepReportAPI.skeleton(props.snapshotId), loadChain(selectedId.value, token)]);
  if (token === requestToken) skeleton.value = treeResult.data.data;
}
function onClosed() { closeSource(); selectedId.value = ""; chain.value = null; legacyVisible.value = false; chainLoading.value = false; viewMode.value = "writing"; writingToken++; resetChapterOpen(); }
watch(() => [props.modelValue, props.snapshotId] as const, ([isOpen, snapshot]) => {
  if (isOpen && snapshot != null) { selectedId.value = ""; void loadAll(); }
  if (!isOpen) { closeSource(); requestToken++; }
}, { immediate: true });
onBeforeUnmount(() => closeSource());

let TreeBranch: ReturnType<typeof defineComponent>;
TreeBranch = defineComponent({
  name: "BidPrepReportTreeBranch",
  props: { node: { type: Object as () => SkeletonNode, required: true }, selectedId: { type: String, required: true } },
  emits: ["select"],
  setup(branchProps, { emit: branchEmit }) {
    return (): VNode => h("div", { class: "tree-branch" }, [
      h("button", { class: ["tree-row", { active: branchProps.selectedId === branchProps.node.node_id }], onClick: () => branchEmit("select", branchProps.node) }, [
        h("span", { class: ["tree-icon", { "tree-icon-subdued": branchProps.node.kind === "toc" }] }, [h("FaSvgIcon", { icon: treeIcon(branchProps.node.kind) })]),
        h("span", { class: "tree-copy" }, [h("strong", branchProps.node.title), h("small", treeMeta(branchProps.node))]),
        branchProps.node.counts?.pending_mandatory ? h("span", { class: "tree-badge danger" }, t("common.bid.prepReport.mustBadge", { count: branchProps.node.counts.pending_mandatory })) : null,
        branchProps.node.counts?.pending_doubt ? h("span", { class: "tree-badge warning" }, t("common.bid.prepReport.doubtBadge", { count: branchProps.node.counts.pending_doubt })) : null,
        branchProps.node.counts?.total > 0 && !branchProps.node.counts?.pending_mandatory && !branchProps.node.counts?.pending_doubt ? h("small", { class: "tree-confirmed" }, `${branchProps.node.counts.confirmed_mandatory}/${branchProps.node.counts.must_review} · ${branchProps.node.counts.confirmed_doubt}/${branchProps.node.counts.doubt}`) : null,
      ]),
      ...(branchProps.node.children ?? []).map((child): VNode => h(TreeBranch, { node: child, selectedId: branchProps.selectedId, onSelect: (node: SkeletonNode) => branchEmit("select", node) })),
    ]);
  },
});
function treeIcon(kind: string) {
  if (kind === "chapter" || kind === "section") return "ri:folder-3-line";
  if (kind === "toc") return "ri:list-check-2";
  if (kind === "table") return "ri:table-line";
  if (kind === "materials_bucket") return "ri:archive-2-line";
  return "ri:file-text-line";
}
function treeMeta(node: SkeletonNode) {
  if (node.kind === "letter") return t("common.bid.prepReport.letterKind", { count: node.meta.row_count ?? 0 });
  if (node.kind === "table") return t("common.bid.prepReport.tableKind", { count: node.meta.factor_count ?? 0, points: node.meta.points_total ?? 0 });
  if (node.kind === "materials_bucket") return t("common.bid.prepReport.materialCount", { count: node.meta.material_count ?? 0 });
  if (node.kind === "toc") return "目录";
  if (node.kind === "section") return t("common.bid.prepReport.chapterCount", { count: node.meta.entity_count ?? 0 });
  if (node.kind === "unassigned") return t("common.bid.prepReport.unassignedCount", { count: node.meta.point_count ?? 0 });
  return t("common.bid.prepReport.chapterCount", { count: node.meta.entity_count ?? 0 });
}
</script>

<style lang="scss">
.bid-prep-report-dialog {
  display: flex;
  flex-direction: column;
  height: min(88dvh, 1000px);
  max-height: 92dvh;
  overflow: hidden;
}
.bid-prep-report-dialog .el-dialog__header { display: none; }
.bid-prep-report-dialog .el-dialog__body { display: flex; flex: 1 1 auto; min-height: 0; padding: var(--fa-space-4, 16px) 0 0; overflow: hidden; }
.bid-prep-report-dialog .el-dialog__footer { flex: 0 0 auto; }
.bid-legacy-results-dialog { display: flex; flex-direction: column; height: min(86dvh, 940px); max-height: 90dvh; margin: 5dvh auto 0 !important; }
.bid-legacy-results-dialog .el-dialog__body { display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0; padding: 0 var(--fa-space-4, 16px) var(--fa-space-4, 16px); overflow: hidden; }
.bid-legacy-results-dialog .bid-legacy-results-dialog__content { display: flex; flex: 1 1 auto; flex-direction: column; width: 100%; min-height: 0; overflow: hidden; }
@media (width <= 760px) { .bid-legacy-results-dialog { height: 94dvh; margin: 3dvh auto 0 !important; } }
</style>

<style scoped lang="scss">
.report-shell { position: relative; display: flex; flex: 1; flex-direction: column; min-width: 0; min-height: 0; color: var(--fa-text-2, var(--el-text-color-regular)); }
.report-head { display: flex; justify-content: space-between; gap: var(--fa-space-4, 16px); padding: 0 var(--fa-space-6, 24px) var(--fa-space-4, 16px); }
.head-copy { min-width: 0; }.title-line,.detail-title { display: flex; align-items: center; gap: var(--fa-space-2, 8px); }.title-line h2 { margin: 0; color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-xl, 20px); }.report-icon { color: var(--el-color-primary); font-size: 20px; }.project-name { margin: var(--fa-space-2, 8px) 0 0; color: var(--fa-text-2, var(--el-text-color-regular)); }.report-meta { margin: var(--fa-space-1, 4px) 0 0; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }
.decision { flex: 0 0 auto; margin: 0 var(--fa-space-6, 24px); overflow: hidden; border: 1px solid var(--fa-border, var(--el-border-color)); border-radius: var(--fa-radius-md, 12px); background: var(--fa-surface-2, var(--el-fill-color-light)); }.decision-main { display: grid; grid-template-columns: 100px 1fr; }.decision-label { display: flex; flex-direction: column; justify-content: center; gap: var(--fa-space-1, 4px); padding: var(--fa-space-3, 12px) var(--fa-space-4, 16px); border-right: 1px solid var(--fa-border, var(--el-border-color)); }.decision-label strong { color: var(--fa-text-1, var(--el-text-color-primary)); }.decision-label span,.stat>span,.key-info { color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }.decision-content { padding: var(--fa-space-3, 12px) var(--fa-space-4, 16px); }.stats { display: flex; justify-content: space-between; gap: var(--fa-space-4, 16px); }.stat { display: flex; align-items: baseline; gap: var(--fa-space-2, 8px); white-space: nowrap; }.stat:not(:first-child) { padding-left: var(--fa-space-4, 16px); border-left: 1px solid var(--fa-border, var(--el-border-color)); }.stat strong { color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-xxl, 24px); font-variant-numeric: tabular-nums; }.stat small { font-size: var(--fa-font-xs, 12px); }.stat.attention strong { color: var(--el-color-warning); }.key-info { display: flex; gap: var(--fa-space-5, 20px); flex-wrap: wrap; padding-top: var(--fa-space-2, 8px); margin-top: var(--fa-space-2, 8px); border-top: 1px solid var(--fa-border, var(--el-border-color)); }.key-info strong { margin-left: var(--fa-space-2, 8px); color: var(--fa-text-1, var(--el-text-color-primary)); }.gate-row { display: flex; gap: var(--fa-space-3, 12px); padding: var(--fa-space-2, 8px) var(--fa-space-4, 16px); border-top: 1px solid var(--fa-border, var(--el-border-color)); }.hints-toggle { display: flex; align-items: center; gap: var(--fa-space-2, 8px); width: 100%; padding: var(--fa-space-2, 8px) var(--fa-space-4, 16px); border: 0; border-top: 1px solid var(--fa-border, var(--el-border-color)); background: transparent; color: var(--fa-text-3, var(--el-text-color-secondary)); text-align: left; cursor: pointer; }.hints-toggle span { margin-left: auto; }.chevron { margin-left: var(--fa-space-2, 8px); }.hints-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--fa-space-4, 16px); padding: var(--fa-space-3, 12px) var(--fa-space-4, 16px); border-top: 1px solid var(--fa-border, var(--el-border-color)); font-size: var(--fa-font-xs, 12px); }.hints-grid strong { display: block; color: var(--fa-text-1, var(--el-text-color-primary)); }
.report-body { display: grid; grid-template-columns: 30% minmax(0, 1fr); flex: 1; min-height: 0; margin-top: var(--fa-space-4, 16px); border-top: 1px solid var(--fa-border, var(--el-border-color)); }.skeleton-pane { display: flex; flex-direction: column; min-height: 0; overflow: hidden; border-right: 1px solid var(--fa-border, var(--el-border-color)); background: var(--fa-surface-2, var(--el-fill-color-light)); }.skeleton-head { padding: var(--fa-space-4, 16px); }.skeleton-head h3,.detail-head h3 { margin: 0; color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-md, 14px); }.skeleton-head p { margin: var(--fa-space-1, 4px) 0 0; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }.tree { flex: 1; min-height: 0; padding: 0 var(--fa-space-3, 12px) var(--fa-space-4, 16px); overflow: auto; }.tree-branch { min-width: 0; }.tree-branch .tree-branch { padding-left: var(--fa-space-3, 12px); border-left: 1px solid var(--fa-border, var(--el-border-color)); }.tree-row { display: flex; align-items: center; gap: var(--fa-space-2, 8px); width: 100%; padding: var(--fa-space-2, 8px); margin: var(--fa-space-1, 4px) 0; border: 0; border-radius: var(--fa-radius-sm, 8px); background: transparent; color: inherit; text-align: left; cursor: pointer; }.tree-row:hover { background: var(--el-fill-color-light); }.tree-row.active { background: color-mix(in srgb, var(--el-color-primary) 10%, var(--fa-surface, var(--el-bg-color))); color: var(--el-color-primary); }.tree-icon { flex: 0 0 auto; }.tree-copy { display: flex; flex: 1; flex-direction: column; min-width: 0; gap: var(--fa-space-1, 4px); }.tree-copy strong { overflow: hidden; color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-sm, 13px); font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }.tree-copy small,.tree-confirmed { color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }.tree-badge { flex: 0 0 auto; padding: 0 var(--fa-space-2, 8px); border-radius: var(--fa-radius-pill, 999px); font-size: var(--fa-font-xs, 12px); }.tree-badge.danger { color: var(--el-color-danger); background: color-mix(in srgb, var(--el-color-danger) 10%, var(--fa-surface, var(--el-bg-color))); }.tree-badge.warning { color: var(--el-color-warning); background: color-mix(in srgb, var(--el-color-warning) 12%, var(--fa-surface, var(--el-bg-color))); }
.detail-pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; }.detail-head { flex: 0 0 auto; padding: var(--fa-space-4, 16px); border-bottom: 1px solid var(--fa-border, var(--el-border-color)); }.detail-title { flex-wrap: wrap; }.detail-title h3 { margin-right: var(--fa-space-2, 8px); font-size: var(--fa-font-lg, 16px); }.minimap { display: flex; flex-wrap: wrap; gap: var(--fa-space-2, 8px); margin-top: var(--fa-space-3, 12px); color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }.detail-scroll { flex: 1; min-height: 0; padding: var(--fa-space-5, 20px) var(--fa-space-6, 24px); overflow: auto; }.stage { position: relative; display: flex; gap: var(--fa-space-4, 16px); margin-bottom: var(--fa-space-6, 24px); }.step { display: grid; flex: 0 0 24px; width: 24px; height: 24px; place-items: center; border-radius: var(--fa-radius-pill, 999px); background: color-mix(in srgb, var(--el-color-primary) 10%, var(--fa-surface, var(--el-bg-color))); color: var(--el-color-primary); font-size: var(--fa-font-xs, 12px); }.stage-content { flex: 1; min-width: 0; }.stage-heading { margin-bottom: var(--fa-space-2, 8px); }.stage-heading h4 { margin: 0; color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-md, 14px); }.stage-card,.location-card,.preview-section { margin-bottom: var(--fa-space-3, 12px); overflow: hidden; border: 1px solid var(--fa-border, var(--el-border-color)); border-radius: var(--fa-radius-md, 12px); background: var(--fa-surface, var(--el-bg-color)); }.requirement-text { display: flex; align-items: center; flex-wrap: wrap; gap: var(--fa-space-2, 8px); padding: var(--fa-space-4, 16px); }.citation { display: block; width: 100%; padding: var(--fa-space-3, 12px) var(--fa-space-4, 16px); border: 0; border-top: 1px solid var(--fa-border, var(--el-border-color)); background: var(--fa-surface-2, var(--el-fill-color-light)); color: var(--fa-text-2, var(--el-text-color-regular)); text-align: left; cursor: pointer; }.citation span { display: block; margin-top: var(--fa-space-1, 4px); color: var(--el-color-primary); font-size: var(--fa-font-xs, 12px); }.review-groups { display: flex; flex-direction: column; gap: var(--fa-space-3, 12px); }.review-group { overflow: hidden; border-left: 3px solid var(--el-color-danger); border-radius: var(--fa-radius-xs, 6px); background: var(--fa-surface-2, var(--el-fill-color-light)); }.doubt-group { border-left-color: var(--el-color-warning); }.group-head { display: flex; align-items: center; justify-content: space-between; gap: var(--fa-space-2, 8px); padding: var(--fa-space-2, 8px) var(--fa-space-3, 12px); background: color-mix(in srgb, var(--el-color-danger) 9%, var(--fa-surface, var(--el-bg-color))); }.doubt-group .group-head { background: color-mix(in srgb, var(--el-color-warning) 12%, var(--fa-surface, var(--el-bg-color))); }.group-head button { border: 0; background: transparent; color: var(--fa-text-1, var(--el-text-color-primary)); font-weight: 600; cursor: pointer; }.group-subtitle { padding: var(--fa-space-2, 8px) var(--fa-space-3, 12px); margin: 0; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }.response-list { padding: 0 var(--fa-space-3, 12px); }.response-row { display: flex; align-items: center; gap: var(--fa-space-2, 8px); width: 100%; min-height: 40px; padding: var(--fa-space-2, 8px) 0; border: 0; border-bottom: 1px solid var(--fa-border, var(--el-border-color)); background: transparent; color: inherit; text-align: left; cursor: pointer; }.response-row.readonly { cursor: default; }.response-mark { color: var(--el-color-warning); font-weight: 700; }.response-row:has(.el-tag--success) .response-mark { color: var(--el-color-success); }.response-text { flex: 1; min-width: 0; }.response-text small { display: block; margin-top: var(--fa-space-1, 4px); color: var(--el-color-success); font-size: var(--fa-font-xs, 12px); }.group-empty,.empty-note { padding: var(--fa-space-3, 12px); color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-sm, 13px); }.auto-group { border-top: 1px solid var(--fa-border, var(--el-border-color)); }.auto-toggle { display: flex; align-items: center; gap: var(--fa-space-2, 8px); width: 100%; padding: var(--fa-space-3, 12px) 0; border: 0; background: transparent; color: var(--fa-text-2, var(--el-text-color-regular)); text-align: left; cursor: pointer; }.auto-toggle span { flex: 1; color: var(--fa-text-3, var(--el-text-color-secondary)); }.materials-list { display: flex; flex-direction: column; gap: var(--fa-space-2, 8px); }.material-card { display: flex; align-items: center; justify-content: space-between; gap: var(--fa-space-3, 12px); padding: var(--fa-space-3, 12px); border: 1px solid var(--fa-border, var(--el-border-color)); border-radius: var(--fa-radius-md, 12px); }.material-card>div { min-width: 0; }.material-card .citation { padding: var(--fa-space-1, 4px) 0 0; border: 0; background: transparent; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }.location-card { padding: var(--fa-space-4, 16px); }.section-chips { display: flex; flex-wrap: wrap; gap: var(--fa-space-2, 8px); }.location-card p { margin: var(--fa-space-3, 12px) 0; color: var(--fa-text-1, var(--el-text-color-primary)); }.factor-table { width: 100%; border-collapse: collapse; font-size: var(--fa-font-xs, 12px); }.factor-table th,.factor-table td { padding: var(--fa-space-2, 8px); border-bottom: 1px solid var(--fa-border, var(--el-border-color)); text-align: left; vertical-align: top; }.factor-table th { color: var(--fa-text-2, var(--el-text-color-regular)); background: var(--el-fill-color-light); }.preview-section { margin-left: 40px; }.preview-section header { display: flex; justify-content: space-between; gap: var(--fa-space-3, 12px); padding: var(--fa-space-3, 12px); }.preview-section header span { color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }.preview-section .factor-table { border-top: 1px solid var(--fa-border, var(--el-border-color)); }.report-error { padding: var(--fa-space-4, 16px); color: var(--el-color-danger); }.report-footer { position: relative; z-index: 1; display: flex; align-items: center; justify-content: space-between; flex: 0 0 auto; padding: var(--fa-space-3, 12px) var(--fa-space-6, 24px); border-top: 1px solid var(--fa-border, var(--el-border-color)); background: var(--fa-surface, var(--el-bg-color)); }
.drawer-layer { position: absolute; inset: 0; z-index: 5; }.drawer-shade { position: absolute; inset: 0; width: 100%; border: 0; background: var(--el-overlay-color); }.source-drawer { position: absolute; inset: 0 0 0 auto; display: flex; flex-direction: column; width: 440px; max-width: 95%; background: var(--fa-surface, var(--el-bg-color)); box-shadow: var(--fa-shadow-modal, var(--el-box-shadow-dark)); }.source-drawer>header { display: flex; justify-content: space-between; gap: var(--fa-space-3, 12px); padding: var(--fa-space-5, 20px); border-bottom: 1px solid var(--fa-border, var(--el-border-color)); }.source-drawer h3 { margin: 0; color: var(--fa-text-1, var(--el-text-color-primary)); }.source-drawer header p { margin: var(--fa-space-2, 8px) 0 0; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }.source-scroll { flex: 1; min-height: 0; padding: var(--fa-space-5, 20px); overflow: auto; background: var(--fa-canvas, var(--el-bg-color-page)); }.source-paper { min-height: 100%; padding: var(--fa-space-6, 24px); background: var(--fa-surface, var(--el-bg-color)); line-height: 1.6; }.source-paper p { padding: var(--fa-space-2, 8px); }.source-paper .highlighted { background: color-mix(in srgb, var(--el-color-warning) 32%, var(--fa-surface, var(--el-bg-color))); color: var(--fa-text-1, var(--el-text-color-primary)); }.source-location { padding: var(--fa-space-3, 12px) var(--fa-space-5, 20px); border-top: 1px solid var(--fa-border, var(--el-border-color)); color: var(--el-color-primary); font-size: var(--fa-font-xs, 12px); }.confirm-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--fa-space-3, 12px); padding: var(--fa-space-3, 12px) var(--fa-space-5, 20px); border-top: 1px solid var(--fa-border, var(--el-border-color)); }.confirm-bar p { flex: 1; margin: 0; font-size: var(--fa-font-xs, 12px); }
.report-head { align-items: center; }
.head-actions { display: flex; flex: 0 0 auto; align-items: center; gap: var(--fa-space-2, 8px); }
.legacy-report-btn :deep(span) { display: inline-flex; align-items: center; gap: var(--fa-space-2, 8px); }
.report-body { grid-template-columns: minmax(0, 22fr) minmax(0, 28fr) minmax(0, 50fr); margin-top: 0; }
.info-pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; border-right: 1px solid var(--fa-border, var(--el-border-color)); }
.info-scroll { flex: 1; min-height: 0; padding: 0 var(--fa-space-4, 16px) var(--fa-space-4, 16px); overflow: auto; overflow-wrap: anywhere; }
.project-name { margin-top: 0; color: var(--fa-text-1, var(--el-text-color-primary)); font-weight: 600; }
.key-info { flex-direction: column; gap: var(--fa-space-3, 12px); }
.key-info > span { display: flex; flex-direction: column; gap: var(--fa-space-1, 4px); }
.key-info strong { margin-left: 0; font-size: var(--fa-font-sm, 13px); }
.report-meta { margin-top: var(--fa-space-4, 16px); line-height: 1.5; }
.decision { margin: var(--fa-space-4, 16px) 0 0; border: 0; border-radius: 0; background: transparent; }
.decision-main { display: flex; flex-direction: column; }
.decision-label { flex-direction: row; justify-content: space-between; flex-wrap: wrap; padding: 0 0 var(--fa-space-3, 12px); border: 0; }
.decision-content { padding: 0; }
.stats { flex-direction: column; gap: var(--fa-space-2, 8px); }
.stat { justify-content: space-between; padding: var(--fa-space-2, 8px) var(--fa-space-3, 12px); border-radius: var(--fa-radius-sm, 8px); background: var(--fa-surface-2, var(--el-fill-color-light)); }
.stat:not(:first-child) { padding-left: var(--fa-space-3, 12px); border-left: 0; }
.gate-row { flex-direction: column; align-items: flex-start; padding: var(--fa-space-4, 16px) 0; margin-top: var(--fa-space-4, 16px); }
.gate-row :deep(.el-tag) { max-width: 100%; height: auto; white-space: normal; }
.gate-row :deep(.el-tag__content) { padding-block: var(--fa-space-1, 4px); white-space: normal; }
.hints-toggle { padding-inline: 0; }
.hints-grid { grid-template-columns: 1fr; padding-inline: 0; }
.skeleton-pane { min-width: 0; }
.detail-pane { position: relative; }
.detail-pane-head { padding-bottom: 0; }
.entity-title-reason { margin: var(--fa-space-2, 8px) 0 0; color: var(--el-color-warning); font-size: var(--fa-font-xs, 12px); }
.tree-icon-subdued { color: var(--fa-text-3, var(--el-text-color-secondary)); }
.doc-structure { display: flex; flex: 0 0 auto; flex-direction: column; max-height: 46%; min-height: 0; border-bottom: 1px solid var(--fa-border, var(--el-border-color)); background: var(--fa-surface, var(--el-bg-color)); }
.doc-structure-head { flex: 0 0 auto; padding: var(--fa-space-3, 12px) var(--fa-space-4, 16px) var(--fa-space-2, 8px); border-bottom: 1px solid var(--fa-border, var(--el-border-color)); }
.doc-structure-toggle { display: flex; align-items: center; gap: var(--fa-space-2, 8px); width: 100%; padding: 0; border: 0; background: transparent; color: var(--fa-text-1, var(--el-text-color-primary)); cursor: pointer; }
.doc-structure-toggle strong { font-size: var(--fa-font-md, 14px); }
.doc-structure-count { padding: 0 var(--fa-space-2, 8px); border-radius: var(--fa-radius-pill, 999px); background: color-mix(in srgb, var(--el-color-primary) 12%, var(--fa-surface, var(--el-bg-color))); color: var(--el-color-primary); font-size: var(--fa-font-xs, 12px); font-variant-numeric: tabular-nums; }
.doc-structure-toggle .chevron { margin-left: auto; transition: transform 0.2s ease; }
.doc-structure-toggle[aria-expanded="false"] .chevron { transform: rotate(-90deg); }
.doc-structure-head p { margin: var(--fa-space-1, 4px) 0 0; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }
.doc-structure-list { flex: 1 1 auto; min-height: 0; padding: var(--fa-space-2, 8px) var(--fa-space-3, 12px) var(--fa-space-3, 12px); overflow: auto; }
.doc-chapter { padding: var(--fa-space-2, 8px); margin-bottom: var(--fa-space-2, 8px); border: 1px solid var(--fa-border, var(--el-border-color)); border-radius: var(--fa-radius-sm, 8px); background: var(--fa-surface-2, var(--el-fill-color-light)); }
.doc-chapter-toc { border-color: color-mix(in srgb, var(--el-color-warning) 45%, var(--fa-border, var(--el-border-color))); background: color-mix(in srgb, var(--el-color-warning) 8%, var(--fa-surface, var(--el-bg-color))); }
.doc-chapter-head { display: flex; align-items: flex-start; gap: var(--fa-space-2, 8px); }
.doc-chapter-no { flex: 0 0 auto; padding: 0 var(--fa-space-2, 8px); border-radius: var(--fa-radius-sm, 8px); background: color-mix(in srgb, var(--el-color-primary) 14%, var(--fa-surface, var(--el-bg-color))); color: var(--el-color-primary); font-size: var(--fa-font-xs, 12px); font-variant-numeric: tabular-nums; white-space: nowrap; }
.doc-chapter-copy { display: flex; flex: 1; flex-direction: column; gap: var(--fa-space-1, 4px); min-width: 0; }
.doc-chapter-copy strong { overflow-wrap: anywhere; color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-sm, 13px); font-weight: 500; }
.doc-chapter-copy small { display: flex; flex-wrap: wrap; gap: var(--fa-space-3, 12px); color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }
.doc-chapter-tag { flex: 0 0 auto; }
.doc-chapter-note { margin: var(--fa-space-2, 8px) 0 0; color: var(--el-color-warning); font-size: var(--fa-font-xs, 12px); line-height: 1.5; }
.doc-children-toggle { display: flex; align-items: center; gap: var(--fa-space-2, 8px); padding: 0; margin-top: var(--fa-space-2, 8px); border: 0; background: transparent; color: var(--el-color-primary); font-size: var(--fa-font-xs, 12px); cursor: pointer; }
.doc-children-toggle .chevron { transition: transform 0.2s ease; }
.doc-children-toggle[aria-expanded="false"] .chevron { transform: rotate(-90deg); }
.doc-chapter-children { padding-left: var(--fa-space-4, 16px); margin: var(--fa-space-1, 4px) 0 0; list-style: none; color: var(--fa-text-2, var(--el-text-color-regular)); font-size: var(--fa-font-xs, 12px); }
.doc-chapter-children li { padding: var(--fa-space-1, 4px) 0; overflow-wrap: anywhere; }
@media (max-width: 1200px) {
  .report-body { grid-template-columns: minmax(0, 36fr) minmax(0, 64fr); grid-template-rows: minmax(0, 30fr) minmax(0, 70fr); }
  .info-pane { grid-column: 1 / -1; border-right: 0; border-bottom: 1px solid var(--fa-border, var(--el-border-color)); }
  .info-scroll { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: var(--fa-space-4, 16px); }
  .report-meta { margin-top: 0; }
  .decision { grid-column: 1 / -1; margin-top: 0; }
  .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .stat { flex-wrap: wrap; white-space: normal; }
}
@media (max-width: 760px) {
  .report-head { flex-wrap: wrap; padding-right: var(--fa-space-4, 16px); padding-left: var(--fa-space-4, 16px); }
  .title-line { flex-wrap: wrap; }
  .head-actions { margin-left: auto; }
  .report-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 25fr) minmax(0, 25fr) minmax(0, 50fr); }
  .info-scroll { grid-template-columns: minmax(0, 1fr); }
  .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .skeleton-pane { border-right: 0; border-bottom: 1px solid var(--fa-border, var(--el-border-color)); }
  .detail-scroll { padding: var(--fa-space-4, 16px); }
  .detail-title { align-items: flex-start; }
  .report-footer { padding-right: var(--fa-space-4, 16px); padding-left: var(--fa-space-4, 16px); }
}
</style>

<style scoped lang="scss">
/* ---------- 视图切换（写作清单 / 复核视图） ---------- */
.view-toggle { display: inline-flex; flex: 0 0 auto; padding: var(--fa-space-1, 4px); border: 1px solid var(--fa-border, var(--el-border-color)); border-radius: var(--fa-radius-sm, 8px); background: var(--fa-surface-2, var(--el-fill-color-light)); }
.view-toggle-btn { display: inline-flex; align-items: center; gap: var(--fa-space-1, 4px); padding: var(--fa-space-1, 4px) var(--fa-space-3, 12px); border: 0; border-radius: var(--fa-radius-xs, 6px); background: transparent; color: var(--fa-text-2, var(--el-text-color-regular)); font-size: var(--fa-font-sm, 13px); cursor: pointer; }
.view-toggle-btn.active { background: var(--fa-surface, var(--el-bg-color)); color: var(--el-color-primary); box-shadow: var(--fa-shadow-card, none); }
.view-toggle-btn:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 1px; }

/* ---------- 写作清单视图 ---------- */
.writing-view { display: flex; flex: 1; min-height: 0; }
.writing-scroll { flex: 1; min-width: 0; min-height: 0; padding: var(--fa-space-5, 20px) var(--fa-space-6, 24px); overflow: auto; }
.writing-inner { display: flex; flex-direction: column; gap: var(--fa-space-4, 16px); width: 100%; max-width: 1200px; margin: 0 auto; }
.writing-error { padding: var(--fa-space-3, 12px) var(--fa-space-4, 16px); border: 1px solid var(--el-color-danger); border-radius: var(--fa-radius-md, 12px); color: var(--el-color-danger); }
/* ---------- 标书施工图：抬头 + 报警条 ---------- */
.blueprint-head { display: flex; flex-direction: column; gap: var(--fa-space-3, 12px); }
.blueprint-top { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: var(--fa-space-3, 12px); }
.blueprint-heading { margin: 0; color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-xl, 20px); font-weight: 600; }
.blueprint-sep { padding-inline: var(--fa-space-2, 8px); color: var(--fa-text-3, var(--el-text-color-secondary)); font-weight: 400; }
.blueprint-total { color: var(--fa-text-2, var(--el-text-color-regular)); font-size: var(--fa-font-sm, 13px); font-variant-numeric: tabular-nums; }

.alarm-bar { overflow: hidden; border: 1px solid color-mix(in srgb, var(--el-color-warning) 42%, var(--fa-border, var(--el-border-color))); border-radius: var(--fa-radius-md, 12px); background: color-mix(in srgb, var(--el-color-warning) 7%, var(--fa-surface, var(--el-bg-color))); }
.alarm-toggle { display: flex; align-items: center; gap: var(--fa-space-2, 8px); width: 100%; padding: var(--fa-space-3, 12px) var(--fa-space-4, 16px); border: 0; background: transparent; color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-sm, 13px); text-align: left; cursor: pointer; }
.alarm-toggle:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
.alarm-count { font-weight: 600; }
.alarm-split { display: inline-flex; align-items: center; gap: var(--fa-space-1, 4px); color: var(--fa-text-2, var(--el-text-color-regular)); font-size: var(--fa-font-xs, 12px); font-variant-numeric: tabular-nums; }
.alarm-toggle .chevron { margin-left: auto; color: var(--fa-text-3, var(--el-text-color-secondary)); transition: transform 0.2s ease; }
.alarm-toggle[aria-expanded="false"] .chevron { transform: rotate(-90deg); }
.alarm-dot { display: inline-block; flex: 0 0 auto; width: 8px; height: 8px; border-radius: var(--fa-radius-pill, 999px); background: var(--fa-text-3, var(--el-text-color-secondary)); }
.alarm-dot.red { background: var(--el-color-danger); }
.alarm-dot.yellow { background: var(--el-color-warning); }
.alarm-list { display: flex; flex-direction: column; gap: var(--fa-space-2, 8px); padding: 0 var(--fa-space-4, 16px) var(--fa-space-3, 12px); margin: 0; list-style: none; }
.alarm-item { display: flex; align-items: baseline; gap: var(--fa-space-2, 8px); font-size: var(--fa-font-sm, 13px); line-height: 1.5; }
.alarm-item .alarm-dot { transform: translateY(-1px); }
.alarm-message { color: var(--fa-text-1, var(--el-text-color-primary)); text-align: left; }
.alarm-link { padding: 0; border: 0; background: transparent; color: var(--el-color-primary); cursor: pointer; }
.alarm-link:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }

/* ---------- 章节正文 ---------- */
.blueprint-body { display: flex; flex-direction: column; gap: var(--fa-space-4, 16px); }
.blueprint-chapter { padding: var(--fa-space-4, 16px); border: 1px solid var(--fa-border, var(--el-border-color)); border-radius: var(--fa-radius-md, 12px); background: var(--fa-surface, var(--el-bg-color)); scroll-margin-top: var(--fa-space-4, 16px); }
/* 标题行即折叠开关：整行可点，箭头指示展开方向。 */
.chapter-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--fa-space-2, 8px); width: 100%; padding: var(--fa-space-1, 4px) var(--fa-space-2, 8px); margin: calc(-1 * var(--fa-space-1, 4px)) calc(-1 * var(--fa-space-2, 8px)); border: 0; border-radius: var(--fa-radius-sm, 8px); background: transparent; color: inherit; font: inherit; font-size: var(--fa-font-sm, 13px); text-align: left; cursor: pointer; }
.chapter-head:hover { background: color-mix(in srgb, var(--el-color-primary) 6%, transparent); }
.chapter-head:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
.chapter-head .chevron { flex: 0 0 auto; align-self: center; margin-left: auto; color: var(--fa-text-3, var(--el-text-color-secondary)); transition: transform 0.2s ease; }
.chapter-head[aria-expanded="false"] .chevron { transform: rotate(-90deg); }
.chapter-body { display: flex; flex-direction: column; }
.chapter-no { flex: 0 0 auto; padding: 0 var(--fa-space-2, 8px); border-radius: var(--fa-radius-xs, 6px); background: color-mix(in srgb, var(--el-color-primary) 12%, var(--fa-surface, var(--el-bg-color))); color: var(--el-color-primary); font-size: var(--fa-font-xs, 12px); font-variant-numeric: tabular-nums; }
.chapter-title { margin: 0; color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-lg, 16px); font-weight: 600; overflow-wrap: anywhere; }
.chapter-meta { display: inline-flex; align-items: baseline; flex-wrap: wrap; gap: var(--fa-space-1, 4px); color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); font-variant-numeric: tabular-nums; }
.chapter-block { display: flex; flex-direction: column; gap: var(--fa-space-2, 8px); margin-top: var(--fa-space-3, 12px); }
.chapter-label { margin: 0; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); font-weight: 600; }
.subsection-list { display: flex; flex-direction: column; gap: var(--fa-space-1, 4px); padding: 0; margin: 0; list-style: none; color: var(--fa-text-2, var(--el-text-color-regular)); font-size: var(--fa-font-sm, 13px); }
.subsection-list li { display: flex; align-items: baseline; gap: var(--fa-space-2, 8px); }
.subsection-no { flex: 0 0 auto; color: var(--el-color-primary); font-variant-numeric: tabular-nums; }
.subsection-text { min-width: 0; overflow-wrap: anywhere; }
.chapter-tier-stat { margin: var(--fa-space-3, 12px) 0 0; color: var(--fa-text-2, var(--el-text-color-regular)); font-size: var(--fa-font-xs, 12px); font-variant-numeric: tabular-nums; }
.chapter-formula { margin: var(--fa-space-1, 4px) 0 0; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); line-height: 1.5; overflow-wrap: anywhere; }
.chapter-deductions { display: flex; flex-direction: column; gap: var(--fa-space-1, 4px); margin: var(--fa-space-2, 8px) 0 0; padding: 0; list-style: none; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); line-height: 1.6; }
.chapter-deductions li { display: flex; align-items: baseline; gap: var(--fa-space-2, 8px); }
.chapter-materials { display: flex; flex-direction: column; gap: var(--fa-space-1, 4px); padding: 0; margin: 0; list-style: none; }
.chapter-materials li { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--fa-space-2, 8px); font-size: var(--fa-font-sm, 13px); }
.chapter-material-name { color: var(--fa-text-1, var(--el-text-color-primary)); overflow-wrap: anywhere; }
.chapter-material-meta { color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); overflow-wrap: anywhere; }
/* 卡内列表项序号：弱化色 + 等宽数字，右对齐让正文列对齐。 */
.item-no { flex: 0 0 auto; min-width: 1.6em; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); font-variant-numeric: tabular-nums; text-align: right; }
.item-text { min-width: 0; overflow-wrap: anywhere; }
/* 要求条目：两列悬挂式 —— 序号窄列固定，标题与徽标同在内容列内随文流动，长句折行对齐到文字起始处。 */
.chapter-points { display: flex; flex-direction: column; gap: var(--fa-space-1, 4px); padding: 0; margin: 0; list-style: none; }
.chapter-points li { display: flex; align-items: flex-start; gap: var(--fa-space-2, 8px); font-size: var(--fa-font-sm, 13px); }
.point-main { flex: 1; min-width: 0; }
/* 标题与徽标同在内容容器内随文流动：按钮里只放这一个容器，浏览器才不会把徽标排成独立的一列。 */
.chapter-point-content { max-width: 100%; font: inherit; text-align: left; }
.chapter-point-plain { display: inline; color: var(--fa-text-1, var(--el-text-color-primary)); }
.chapter-point-link { display: inline-block; max-width: 100%; padding: 0; border: 0; background: transparent; color: var(--el-color-primary); font: inherit; text-align: left; cursor: pointer; }
.chapter-point-link:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
.chapter-point-title { overflow-wrap: anywhere; }
.chapter-point-tier { margin-left: var(--fa-space-1, 4px); }
/* 要求分组章节：不带分值序号，与评分章节区分。 */
.blueprint-group { background: var(--fa-surface-2, var(--el-fill-color-light)); }
/* 附录行：格式附件汇总，文末一行收口。 */
.blueprint-appendix { padding-top: var(--fa-space-3, 12px); border-top: 1px solid var(--fa-border, var(--el-border-color)); color: var(--fa-text-2, var(--el-text-color-regular)); font-size: var(--fa-font-sm, 13px); line-height: 1.6; }

/* ---------- 投标关键信息卡 ---------- */
.panel-head { display: flex; align-items: center; gap: var(--fa-space-2, 8px); }
.panel-head h4 { margin: 0; color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-md, 14px); font-weight: 600; }
.panel-hint { margin: var(--fa-space-2, 8px) 0 0; color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }
.key-info-card { padding: var(--fa-space-4, 16px); border: 1px solid var(--fa-border, var(--el-border-color)); border-radius: var(--fa-radius-md, 12px); background: var(--fa-surface, var(--el-bg-color)); }
.key-info-card .panel-head { color: var(--el-color-primary); }
.key-info-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: var(--fa-space-3, 12px); margin-top: var(--fa-space-3, 12px); }
.key-info-cell { display: flex; flex-direction: column; gap: var(--fa-space-1, 4px); min-width: 0; padding: var(--fa-space-3, 12px); border: 1px solid var(--fa-border, var(--el-border-color)); border-radius: var(--fa-radius-sm, 8px); background: var(--fa-surface-2, var(--el-fill-color-light)); }
.key-info-label { color: var(--fa-text-3, var(--el-text-color-secondary)); font-size: var(--fa-font-xs, 12px); }
.key-info-value { color: var(--fa-text-1, var(--el-text-color-primary)); font-size: var(--fa-font-md, 14px); font-weight: 600; overflow-wrap: anywhere; }
/* 临期（≤7 天）：整格标红，与同行「临期自动标红」一致。 */
.countdown-cell { border-color: color-mix(in srgb, var(--el-color-danger) 45%, var(--fa-border, var(--el-border-color))); background: color-mix(in srgb, var(--el-color-danger) 6%, var(--fa-surface, var(--el-bg-color))); }
.countdown-cell .key-info-value { color: var(--el-color-danger); }

@media (max-width: 760px) {
  .writing-scroll { padding: var(--fa-space-4, 16px); }
}
</style>
