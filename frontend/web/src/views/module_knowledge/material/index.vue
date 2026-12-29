<!-- 知识材料台账：上传 → 解析 → 切片 → 审核 全生命周期入口（页面级权限，无按钮级权限） -->
<template>
  <div
    v-loading="materialOperationLoading"
    :element-loading-text="materialOperationText"
    element-loading-background="rgba(255, 255, 255, 0.72)"
    class="fa-full-height"
  >
    <template v-if="!activeBase">
      <div class="flex items-center justify-between mb-4">
        <h2 class="text-lg font-semibold m-0">知识库</h2>
        <div class="base-list-actions">
          <ElCheckbox
            :model-value="allBasesSelected"
            :indeterminate="selectedBaseIds.length > 0 && !allBasesSelected"
            :disabled="baseLoading || bases.length === 0 || deletingBaseId !== null || batchDeletingBases"
            @change="toggleAllBaseSelection"
          >
            全选
          </ElCheckbox>
          <ElButton
            type="danger"
            plain
            :disabled="selectedBaseIds.length === 0 || deletingBaseId !== null || batchDeletingBases"
            :loading="batchDeletingBases"
            @click="handleBatchDeleteBases"
          >
            批量删除{{ selectedBaseIds.length ? `(${selectedBaseIds.length})` : "" }}
          </ElButton>
          <ElButton type="primary" @click="openBaseForm()">新建知识库</ElButton>
        </div>
      </div>
      <div v-loading="baseLoading" class="base-grid">
        <ElAlert v-if="baseError" type="error" :title="baseError" show-icon>
          <template #default>
            <ElButton text type="primary" @click="retryLoadBases">重试</ElButton>
          </template>
        </ElAlert>
        <ElEmpty v-else-if="!baseLoading && bases.length === 0" description="暂无知识库" />
        <ElCard v-for="base in bases" :key="base.id" shadow="hover" class="base-card">
          <div class="base-card__heading">
            <ElCheckbox
              :model-value="selectedBaseIds.includes(base.id)"
              :disabled="deletingBaseId !== null || batchDeletingBases"
              :aria-label="`选择知识库：${base.name}`"
              @change="toggleBaseSelection(base.id, $event)"
            />
            <div class="base-card__heading-main">
              <button class="base-title" @click="enterBase(base)">
                <FaSvgIcon icon="ri:book-open-line" class="base-title__icon" aria-hidden="true" />
                <span>{{ base.name }}</span>
              </button>
              <ElDropdown @command="(command: string) => handleBaseCommand(command, base)">
                <ElButton text aria-label="知识库操作"><i class="ri-more-2-fill" /></ElButton>
                <template #dropdown>
                  <ElDropdownMenu>
                    <ElDropdownItem command="edit">编辑</ElDropdownItem>
                  </ElDropdownMenu>
                </template>
              </ElDropdown>
            </div>
          </div>
          <p class="base-description">{{ base.description || "暂无描述" }}</p>
          <div class="base-card__actions">
            <ElButton type="primary" plain @click="enterBase(base)">进入知识库</ElButton>
            <ElButton
              type="danger"
              plain
              :loading="deletingBaseId === base.id"
              :disabled="deletingBaseId !== null"
              @click="handleDeleteBase(base)"
            >
              删除
            </ElButton>
          </div>
        </ElCard>
      </div>
      <FaDialog
        v-model="baseDialogVisible"
        :title="baseForm.id ? '编辑知识库' : '新建知识库'"
        :form-mode="baseForm.id ? 'update' : 'create'"
        :confirm-loading="baseSubmitting"
        @confirm="submitBaseForm"
      >
        <ElForm :model="baseForm" label-width="90px">
          <ElFormItem label="名称" required>
            <ElInput v-model="baseForm.name" maxlength="100" show-word-limit />
          </ElFormItem>
          <ElFormItem label="描述">
            <ElInput v-model="baseForm.description" type="textarea" :rows="3" maxlength="500" show-word-limit />
          </ElFormItem>
        </ElForm>
      </FaDialog>
    </template>
    <div v-else>
    <div class="flex items-center justify-between mb-3">
          <div class="flex items-center gap-2">
            <ElButton type="primary" @click="leaveBase"><i class="ri-arrow-left-line" /> 返回知识库</ElButton>
            <span class="font-semibold">{{ activeBase.name }}</span>
            <!-- 暂不开放，取消注释即可恢复 -->
            <!-- <ElButton v-if="canConfigureMetadata" text @click="metadataManagerVisible = true">自定义字段</ElButton> -->
      </div>
    </div>
    <FaSearchBar
      v-show="showSearchBar"
      ref="searchBarRef"
      v-model="searchForm"
      :items="materialSearchItems"
      :rules="searchBarRules"
      :is-expand="false"
      :show-expand="true"
      :show-reset="true"
      :show-search="true"
      :default-expanded="false"
      include-audit
      @search="handleSearchBarSearch"
      @reset="onResetSearch"
    />

    <ElCard class="fa-table-card" :style="{ 'margin-top': showSearchBar ? '12px' : '0' }">
      <FaTableHeader
        v-model:columns="columnChecks"
        v-model:showSearchBar="showSearchBar"
        :loading="loading"
        @refresh="refreshData"
      >
        <template #left>
          <div class="ledger-toolbar">
            <div class="ledger-toolbar__group">
              <ElButton @click="openQaImportForMaterial()">
                <FaSvgIcon icon="ri:question-answer-line" class="mr-2" />导入问答对
              </ElButton>
              <ElButton type="primary" :loading="documentPreviewing" @click="triggerUpload">
                <FaSvgIcon icon="ri:upload-cloud-2-line" class="mr-2" />上传文档
              </ElButton>
            </div>
            <span class="ledger-format-hint">文档：{{ DOCUMENT_EXT_LABEL }} · QA：{{ QA_EXT_LABEL }}</span>
            <ElDivider direction="vertical" />
            <div class="ledger-toolbar__group">
              <ElButton :loading="parsing" :disabled="parsing" @click="handleParsePending">
                解析待处理
              </ElButton>
              <ElButton
                :loading="parsing"
                :disabled="selectedMaterialIds.length === 0 || parsing"
                @click="handleParseSelected"
              >
                解析选中{{ selectedMaterialIds.length ? `(${selectedMaterialIds.length})` : "" }}
              </ElButton>
              <ElButton
                type="danger"
                plain
                :disabled="selectedIds.length === 0"
                :loading="batchDeleting"
                @click="handleBatchDelete"
              >
                删除{{ selectedIds.length ? `(${selectedIds.length})` : "" }}
              </ElButton>
            </div>
            <input
              ref="uploadInputRef"
              type="file"
              class="hidden"
              :accept="DOCUMENT_UPLOAD_ACCEPT"
              @change="handleUploadFile"
            />
            <span v-if="parseTask" class="parse-task-hint" :class="{ 'is-failed': parseTask.status === 'failed' }">
              后台解析 {{ parseTask.done }}/{{ parseTask.total }}<template v-if="parseTask.failed">（失败 {{ parseTask.failed }}）</template>
            </span>
          </div>
        </template>
      </FaTableHeader>

      <FaTable
        mobile-cards
        ref="faTableRef"
        :row-key="assetRowKey"
        :loading="loading"
        :data="data"
        :columns="columns"
        :pagination="pagination"
        @selection-change="onTableSelectionChange"
        @pagination:size-change="handleSizeChange"
        @pagination:current-change="handleCurrentChange"
        :error="error"
        @retry="getData"
      />
    </ElCard>

    <!-- 暂不开放，取消注释即可恢复 -->
    <!--
    <MetadataFieldsManager
      v-model="metadataManagerVisible"
      :kb-id="activeBase.id"
      :base-name="activeBase.name"
      @changed="loadMetadataFields"
    />
    -->

    <!-- 材料详情 / 编辑 -->
    <FaDialog
      v-model="dialogVisible.visible"
      :title="dialogVisible.title"
      dialog-class="crud-embed-dialog"
      modal-class="crud-embed-dialog"
      :form-mode="dialogVisible.type"
      :confirm-loading="submitLoading"
      @cancel="handleCloseDialog"
        @confirm="dialogVisible.type === 'detail' ? handleCloseDialog() : submitMaterialForm()"
      :size="dialogVisible.type === 'detail' ? 'xl' : 'lg'"
    >
      <template v-if="dialogVisible.type === 'detail'">
        <div class="material-detail-layout">
          <section class="material-detail-layout__main">
            <FaDescriptions
              :column="2"
              :data="detailFormData"
              :items="materialDetailItems"
              label-width="110px"
              max-height="70vh"
            >
              <template #stage="{ row }">
                <FaStatusTag :type="parseStateMeta((row as MaterialTable)).type" :label="parseStateMeta((row as MaterialTable)).label" />
              </template>
              <template #status="{ row }">
                <FaStatusTag :type="statusTagType((row as MaterialTable)?.status).type" :label="statusTagType((row as MaterialTable)?.status).label" />
              </template>
              <template #tags="{ row }">
                <span>{{ formatClassificationTags((row as MaterialTable)?.tags) }}</span>
              </template>
              <template #content_type="{ row }">
                <span>{{ classificationLabel(contentTypeOptions, (row as MaterialTable)?.content_type) }}</span>
              </template>
              <template #metadata="{ row }">
                <span>{{ formatMetadata((row as MaterialTable).metadata) || "—" }}</span>
              </template>
              <template #source_file="{ row }">
                <ElLink v-if="/^https?:\/\//i.test((row as MaterialTable).source_file ?? '')" :href="(row as MaterialTable).source_file" target="_blank" rel="noopener noreferrer" type="primary">
                  查看原件
                </ElLink>
                <span v-else>{{ (row as MaterialTable).source_file || "—" }}</span>
              </template>
            </FaDescriptions>
          </section>

          <!-- 图片 / 附件区：只读展示 + 独立上传/删除入口（不新增菜单与权限节点） -->
          <section class="material-assets">
          <div class="material-assets__header">
            <span class="material-assets__title">图片 / 附件（{{ materialAssets.length }}）</span>
            <ElUpload
              ref="assetUploadRef"
              :auto-upload="false"
              :show-file-list="false"
              :accept="imageAccept"
              :on-change="onAssetFileChange"
              class="material-assets__upload"
            >
              <ElButton size="small" :loading="assetUploading">上传图片</ElButton>
            </ElUpload>
          </div>
          <ElAlert
            v-if="materialAssets.length"
            type="info"
            :closable="false"
            show-icon
            class="material-assets__tip"
            title="图片像素不受文本脱敏器保护，复用前请自行核对是否含客户名称或签章。"
          />
          <div v-if="assetLoading" class="material-assets__empty">图片加载中…</div>
          <div v-else-if="!materialAssets.length" class="material-assets__empty">
            暂无图片或附件。解析 DOCX 后自动抽取正文与表格中的内嵌图片，也可在此手动上传。
          </div>
          <div v-else class="material-assets__list">
            <figure v-for="asset in materialAssets" :key="asset.asset_id" class="material-asset">
              <ElImage
                :src="asset.file_url"
                :preview-src-list="materialAssetPreviewList"
                :initial-index="materialAssetPreviewIndex(asset)"
                fit="cover"
                preview-teleported
                class="material-asset__thumb"
              >
                <template #error>
                  <div class="material-asset__fallback">
                    <span>{{ assetOriginLabel(asset) }}</span>
                  </div>
                </template>
              </ElImage>
              <figcaption class="material-asset__caption" :title="asset.description || asset.file_url">
                {{ assetCaption(asset) }}
              </figcaption>
              <ElButton text type="danger" size="small" class="material-asset__remove" @click="removeMaterialAsset(asset)">
                删除
              </ElButton>
            </figure>
          </div>
          </section>
        </div>
      </template>
      <template v-else>
        <FaForm
          scrollbar
          max-height="70vh"
          ref="dataFormRef"
          v-model="formData"
          :items="materialDialogFormItems"
          :rules="rules"
          label-suffix=":"
          :label-width="110"
          label-position="right"
          :span="24"
          :gutter="16"
          :show-reset="false"
          :show-submit="false"
          class="crud-dialog-art-form"
        />
        <!-- 暂不开放，取消注释即可恢复 -->
        <!--
        <MetadataFieldsForm
          v-model="formData.metadata"
          :fields="metadataFields"
          asset-kind="material"
        />
        -->
        <ClassificationForm
          v-if="dialogVisible.type === 'update'"
          v-model:content-type="materialContentType"
          v-model:tags="materialTags"
          :type-options="contentTypeOptions"
          :tag-options="knowledgeTagOptions"
        />
      </template>
    </FaDialog>

    <!-- 切片预览 -->
      <ChunkDrawer
        ref="chunkDrawerRef"
        v-model="chunkDrawerVisible"
        :material="chunkMaterial"
        :initial-tab="chunkDrawerInitialTab"
        @refreshed="refreshData"
        @qa-create="openQaCreateForMaterial"
        @qa-import="openQaImportForMaterial"
        @qa-edit="openQaEditFromUnit"
        @qa-delete="deleteQaUnit"
        @operation="chunkOperationText = $event"
      />

    <!-- 问答对新增 / 编辑（问答对正文在 kb_qa，与材料编辑表单不同） -->
    <ElDialog
      v-model="qaDialogVisible"
      :title="qaEditing.id ? '编辑问答对' : '新增问答对'"
      width="640px"
      destroy-on-close
    >
      <ElForm label-position="top">
        <ElAlert
          v-if="qaEditing.fail_reason"
          type="warning"
          :closable="false"
          show-icon
          class="mb-3"
          :title="`驳回原因：${qaEditing.fail_reason}`"
        />
        <ElFormItem label="问题" required>
          <ElInput v-model="qaEditing.question" type="textarea" :rows="3" maxlength="2000" show-word-limit placeholder="标准问题" />
        </ElFormItem>
        <ElFormItem label="答案" required>
          <ElInput v-model="qaEditing.answer" type="textarea" :rows="6" maxlength="10000" show-word-limit placeholder="标准答案（保存时会重新脱敏并更新向量）" />
        </ElFormItem>
        <ElFormItem label="相似问题（分号或逗号分隔）">
          <ElInput v-model="qaSimilarText" placeholder="例如：保证金缴纳时间;投标截止" />
        </ElFormItem>
        <!-- 暂不开放，取消注释即可恢复 -->
        <!--
        <MetadataFieldsForm
          v-model="qaEditing.metadata"
          :fields="metadataFields"
          asset-kind="qa"
        />
        -->
        <ClassificationForm
          v-if="activeBase"
          v-model:content-type="qaEditing.content_type"
          v-model:tags="qaEditing.tags"
          :type-options="contentTypeOptions"
          :tag-options="knowledgeTagOptions"
        />
      </ElForm>
      <template #footer>
        <ElButton @click="qaDialogVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="qaSaving" @click="submitQaForm">保存</ElButton>
      </template>
    </ElDialog>

    <!-- 批量导入问答对：先预览解析结果，确认后才真正导入 -->
    <ElDialog v-model="qaImportVisible" title="批量导入问答对" width="760px" destroy-on-close @closed="closeQaImport">
      <ElAlert
        type="info"
        :closable="false"
        show-icon
        class="mb-4"
        :title="`支持 ${QA_EXT_LABEL}（Excel 表头：问题/答案/相似问题；TXT 用「## 分块 + 问题：/回答：」）。导入后为待发布状态，需发布后进入检索。`"
      />
      <!-- 暂不开放，取消注释即可恢复 -->
      <!--
      <MetadataFieldsForm
        v-model="qaImportMetadata"
        :fields="metadataFields"
        asset-kind="qa"
      />
      -->
      <ClassificationForm
        v-if="activeBase"
        v-model:content-type="qaImportClassification.contentType"
        v-model:tags="qaImportClassification.tags"
        :type-options="contentTypeOptions"
        :tag-options="knowledgeTagOptions"
      />
      <div class="flex flex-wrap gap-2 mb-4">
        <ElButton size="small" @click="downloadQaTemplate('excel')">下载 Excel 模板</ElButton>
        <ElButton size="small" @click="downloadQaTemplate('txt')">下载 TXT 模板</ElButton>
      </div>
      <ElUpload
        :auto-upload="false"
        :limit="1"
        :accept="QA_UPLOAD_ACCEPT"
        :on-change="onQaFileChange"
        :on-remove="onQaFileRemove"
        :file-list="qaFileList"
      >
        <template #tip><div class="el-upload__tip">单次导入一个文件；解析失败的行会在结果中列出，不影响其它行。</div></template>
        <ElButton :loading="qaPreviewing">选择文件</ElButton>
      </ElUpload>

      <template v-if="qaPreview">
        <div class="preview-summary">
          <div class="summary-item">
            <span class="summary-label">文件</span>
            <span class="summary-value">{{ qaPreview.file_name }}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">可导入</span>
            <span class="summary-value">{{ qaPreview.items.length }} 条</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">解析失败</span>
            <span class="summary-value">{{ qaPreview.errors.length }} 条</span>
          </div>
        </div>
        <ElAlert
          v-if="qaPreview.errors.length"
          type="warning"
          :closable="false"
          show-icon
          class="mb-4"
          :title="`${qaPreview.errors.length} 行解析失败，导入时将被跳过`"
          :description="qaPreview.errors.map((error) => `${error.index > 0 ? `第 ${error.index} 行：` : ''}${error.reason}`).join('；')"
        />
        <ElTable :data="qaPreview.items" border stripe max-height="320" empty-text="未解析出问答对">
          <ElTableColumn type="index" label="#" width="60" align="center" />
          <ElTableColumn prop="question" label="问题" min-width="200" show-overflow-tooltip />
          <ElTableColumn label="答案" min-width="240">
            <template #default="{ row }">
              <span class="qa-answer-preview">{{ previewText(row.answer) }}</span>
            </template>
          </ElTableColumn>
          <ElTableColumn label="相似问题" min-width="160" show-overflow-tooltip>
            <template #default="{ row }">{{ (row.similar_questions ?? []).join("、") || "—" }}</template>
          </ElTableColumn>
          <ElTableColumn label="元数据" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">{{ formatMetadata(row.metadata) || "—" }}</template>
          </ElTableColumn>
        </ElTable>
      </template>

      <template #footer>
        <ElButton @click="closeQaImport">取消</ElButton>
        <ElButton
          type="primary"
          :loading="qaImporting"
          :disabled="!qaPreview?.items.length"
          @click="submitQaImport"
        >
          确认导入{{ qaPreview?.items.length ? ` ${qaPreview.items.length} 条` : "" }}
        </ElButton>
      </template>
    </ElDialog>

    <!-- 文档解析预览：确认后才真正上传入库 -->
    <FaDialog
      v-model="documentPreviewVisible"
      title="文档解析预览"
      width="min(1360px, calc(100vw - 32px))"
      @closed="closeDocumentPreview"
    >
      <div v-if="documentPreview" class="document-preview">
        <ElAlert
          v-if="previewOcrFailedPages.length"
          type="warning"
          :closable="false"
          show-icon
          class="mb-4"
          title="部分页面未能识别，内容可能不完整"
          :description="`未识别页：${previewOcrFailedPages.map((page) => `第 ${page} 页`).join('、')}。这些页面可能无法通过知识库检索找到；请以原 PDF 页面为准。`"
        />
        <ElAlert
          v-else-if="previewOcrPageNumbers.length"
          type="info"
          :closable="false"
          show-icon
          class="mb-4"
          :title="`已通过 OCR 识别 ${previewOcrPageNumbers.length} 页`"
          description="页面图像已发送至配置的千问云端 OCR 服务。OCR 文本仅用于检索辅助，识别结果可能有误；请以原 PDF 页面为准。"
        />
        <ElAlert
          v-if="documentPreview.format === 'pdf'"
          type="info"
          :closable="false"
          show-icon
          class="mb-4"
          title="仅对没有可提取文字的页面调用千问云端 OCR"
          description="OCR 启用时，无文字层的扫描页图像会发送到现有千问 API 配置；含少量文字层但正文不完整的页面不会自动补扫。启用前请确认文件可发送至云端，并以原 PDF 页面为准。"
        />
        <div class="preview-summary">
          <div class="summary-item">
            <span class="summary-label">文件</span>
            <span class="summary-value document-preview__filename">{{ documentPreview.file_name }}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">格式</span>
            <span class="summary-value">{{ documentPreview.format }}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">页数</span>
            <span class="summary-value">{{ documentPreview.page_count }}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">字数</span>
            <span class="summary-value">{{ documentPreview.char_count.toLocaleString("zh-CN") }}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">切片数</span>
            <span class="summary-value">{{ documentPreview.chunks.length }}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">图片数</span>
            <span class="summary-value">{{ documentPreview.image_count ?? 0 }}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">正文上限</span>
            <span class="summary-value">{{ documentPreview.max_chars.toLocaleString("zh-CN") }} 字</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">块间重叠</span>
            <span class="summary-value">{{ Math.round(documentPreview.overlap_ratio * 100) }}%</span>
          </div>
        </div>
        <div class="document-preview__columns">
        <section class="document-preview__main" aria-label="切片预览">
          <ClassificationForm
            v-if="activeBase"
            v-model:content-type="uploadClassification.contentType"
            v-model:tags="uploadClassification.tags"
            :type-options="contentTypeOptions"
            :tag-options="knowledgeTagOptions"
          />
          <ElTable :data="documentPreview.chunks" border stripe max-height="420" empty-text="未解析出切片">
            <ElTableColumn prop="index" label="序号" width="60" align="center" />
            <ElTableColumn label="页码" width="60" align="center">
              <template #default="{ row }">
                <span>{{ row.page ?? "—" }}</span>
                <ElTag v-if="isOcrPage(row.page)" size="small" type="warning" effect="plain" class="ml-1">OCR</ElTag>
              </template>
            </ElTableColumn>
            <ElTableColumn label="段落 / 标题路径" min-width="128" show-overflow-tooltip>
              <template #default="{ row }">{{ row.paragraph || "—" }}</template>
            </ElTableColumn>
            <ElTableColumn label="结构类型" width="100" align="center">
              <template #default="{ row }">
                <ElTag size="small" type="info" effect="plain">{{ structureTypeLabel(row.structure_type) }}</ElTag>
              </template>
            </ElTableColumn>
            <ElTableColumn label="内容预览" min-width="200">
              <template #default="{ row }">
                <div class="chunk-preview-cell">
                  <span class="qa-answer-preview">{{ previewText(row.content.replace(/<\/?(?:table|thead|tbody|tfoot|tr|td|th)\b[^>]*>/gi, " ")) }}</span>
                  <ElButton text type="primary" size="small" @click.stop="openChunkDetail(row as ParsePreviewChunk)">
                    查看全文
                  </ElButton>
                </div>
              </template>
            </ElTableColumn>
          </ElTable>
        </section>
        <aside class="document-preview__sidebar" aria-label="图片关联和解析信息">
          <section v-if="documentPreview.images?.length" class="preview-images">
            <h3 class="preview-images__title">图片说明与切片关联</h3>
            <ul class="preview-images__list" tabindex="0" aria-label="图片说明与切片关联列表">
              <li v-for="(image, index) in documentPreview.images" :key="index">
                <div>{{ image.description || "无图片说明" }}</div>
                <small>
                  {{ image.location === "table" ? "表格" : "正文" }} ·
                  {{ image.chunk_index == null ? "未关联切片" : `切片 ${image.chunk_index}` }}
                </small>
              </li>
            </ul>
          </section>
        <div class="chunk-diagnostics">
          <div class="chunk-diagnostics__row">
            <span class="chunk-diagnostics__label">生效策略</span>
            <ElTag :type="previewStrategyTagType" size="small" effect="plain">
              {{ previewStrategyLabel }}
            </ElTag>
            <span class="chunk-diagnostics__hint">{{ previewStrategyHint }}</span>
          </div>
          <div class="chunk-diagnostics__row">
            <span class="chunk-diagnostics__label">结构分布</span>
            <span class="chunk-diagnostics__values">
              <ElTag
                v-for="item in previewStructureCounts"
                :key="item.key"
                size="small"
                type="info"
                effect="plain"
              >
                {{ item.label }} {{ item.count }}
              </ElTag>
              <span v-if="!previewStructureCounts.length" class="chunk-diagnostics__empty">
                后端未返回结构统计
              </span>
            </span>
          </div>
          <div class="chunk-diagnostics__row">
            <span class="chunk-diagnostics__label">回退原因</span>
            <span class="chunk-diagnostics__values">
              <ElTag
                v-for="item in previewFallbackReasons"
                :key="item.key"
                size="small"
                type="warning"
                effect="plain"
              >
                {{ item.label }} {{ item.count }}
              </ElTag>
              <span v-if="!previewFallbackReasons.length" class="chunk-diagnostics__empty">
                无回退
              </span>
            </span>
          </div>
          <div class="chunk-diagnostics__row">
            <span class="chunk-diagnostics__label">去重切片</span>
            <span class="chunk-diagnostics__values">
              <span class="chunk-diagnostics__value">{{ previewDeduplicatedCount }} 块</span>
              <span class="chunk-diagnostics__hint">{{ previewDedupHint }}</span>
            </span>
          </div>
        </div>
        <ElAlert
          type="info"
          :closable="false"
          show-icon
          title="预览仅解析、不入库；确认上传后才会登记台账并生成切片。"
          :description="previewChunkingDescription"
        />
        <ElAlert
          v-if="documentPreviewError"
          type="error"
          :closable="false"
          show-icon
          class="mt-3"
          title="解析预览失败，文件尚未上传"
          :description="documentPreviewError"
        />
        </aside>
        </div>
      </div>
      <div v-else-if="documentPreviewing" class="document-preview__loading" role="status" aria-live="polite">
        正在解析预览。{{ documentPreviewIsPdf ? "扫描 PDF 的 OCR 可能需要一些时间，请稍候；" : "请稍候；" }}文件尚未上传。
      </div>
      <ElAlert
        v-else-if="documentPreviewError"
        type="error"
        :closable="false"
        show-icon
        title="解析预览失败，文件尚未上传"
        :description="documentPreviewError"
      />
      <template #footer>
        <ElButton @click="closeDocumentPreview">取消</ElButton>
        <ElButton
          type="primary"
          :loading="uploading"
          :disabled="!documentPreviewFile || documentPreviewing"
          @click="confirmDocumentUpload"
        >
          确认上传入库
        </ElButton>
      </template>
    </FaDialog>
    <ElDialog
      v-model="chunkDetailVisible"
      title="切片完整内容"
      width="min(880px, calc(100vw - 32px))"
      append-to-body
      destroy-on-close
      @closed="chunkDetail = null"
    >
      <template v-if="chunkDetail">
        <div class="chunk-detail-meta">
          <span>切片 {{ chunkDetail.index + 1 }}</span>
          <span>页码 {{ chunkDetail.page ?? "—" }}</span>
          <span>结构 {{ structureTypeLabel(chunkDetail.structure_type) }}</span>
          <span>{{ (chunkDetail.content ?? "").length.toLocaleString("zh-CN") }} 字</span>
        </div>
        <KnowledgeText class="chunk-full-content" :content="chunkDetail.content || '—'" />
      </template>
      <template #footer>
        <ElButton @click="chunkDetailVisible = false">关闭</ElButton>
        <ElButton type="primary" @click="copyChunkDetail">
          <FaSvgIcon icon="ri:file-copy-line" class="mr-2" />复制内容
        </ElButton>
      </template>
    </ElDialog>
    </div>
  </div>
</template>

<script setup lang="ts">
import { h } from "vue";
import KnowledgeText from "@/views/module_knowledge/components/KnowledgeText.vue";
import { Clock, Loading } from "@element-plus/icons-vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessageBox } from "element-plus";
import type { ElUpload } from "element-plus";
import type { UploadFile, UploadFiles } from "element-plus";
import BaseAPI, { type KnowledgeBase } from "@/api/module_knowledge/base";
import { useCrudForm } from "@/hooks/core/useCrudForm";
import {
  makeStatusFormatter,
  renderTableOperationCell,
  resolveStatusColumns,
  type TableOperationAction,
} from "@utils";
import {
  DOCUMENT_FILE_EXTENSIONS,
  IMAGE_FILE_EXTENSIONS,
  QA_FILE_EXTENSIONS,
  assetRowKey,
  acceptOf,
  canOpenContentUnits,
  chunkStrategyHint,
  chunkStrategyLabel,
  deduplicatedCountOf,
  fallbackReasonEntries,
  groupRowsByAssetType,
  isAllowedFileExtension,
  normalizeAssetType,
  resolveChunkStrategy,
  structureCountEntries,
  structureTypeLabel,
} from "@utils";
import { assetCaption, assetOriginLabel } from "@utils/knowledge";
import AssetAPI, { type AssetImage } from "@/api/module_knowledge/asset";
import MaterialAPI, { type MaterialForm, type MaterialPageQuery, type MaterialTable } from "@/api/module_knowledge/material";
import QAPairAPI, { type QAPairPreviewResult, type QAPairTable } from "@/api/module_knowledge/qa_pair";
import MetadataAPI, { type AssetMetadata, type KnowledgeMetadataField } from "@/api/module_knowledge/metadata";
import ParseAPI, { type ParsePreviewChunk, type ParsePreviewResult, type ParseTaskStatus } from "@/api/module_knowledge/parse";
import download from "@/utils/download";
import ChunkDrawer from "./components/ChunkDrawer.vue";
import ClassificationForm, { type ClassificationOption } from "./components/ClassificationForm.vue";
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Reserved while custom metadata UI is disabled.
import MetadataFieldsForm from "./components/MetadataFieldsForm.vue";
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Used by the reserved template block above.
import MetadataFieldsManager from "./components/MetadataFieldsManager.vue";
import DictAPI, { type DictDataTable } from "@/api/module_system/dict";
import type { SearchFormItem } from "@/components/forms/fa-search-bar/index.vue";
import type FaSearchBar from "@/components/forms/fa-search-bar/index.vue";
import type { FormItem } from "@/components/forms/fa-form/index.vue";
import FaForm from "@/components/forms/fa-form/index.vue";
import FaDescriptions from "@/components/display/fa-descriptions/index.vue";
import FaDialog from "@/components/modal/fa-dialog/index.vue";
import FaTableHeader from "@/components/tables/fa-table-header/index.vue";

defineOptions({ name: "KnowledgeMaterial", inheritAttrs: false });

const bases = ref<KnowledgeBase[]>([]);
const basesLoaded = ref(false);
const baseLoading = ref(false);
const baseError = ref("");
const baseSubmitting = ref(false);
const deletingBaseId = ref<number | null>(null);
const batchDeletingBases = ref(false);
const selectedBaseIds = ref<number[]>([]);
const allBasesSelected = computed(() => bases.value.length > 0 && selectedBaseIds.value.length === bases.value.length);
const baseDialogVisible = ref(false);
const route = useRoute();
const router = useRouter();
const requestedBaseId = computed(() => {
  const value = Array.isArray(route.query.kb_id) ? route.query.kb_id[0] : route.query.kb_id;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
});
const activeBase = computed(() => bases.value.find((base) => base.id === requestedBaseId.value) ?? null);
const baseForm = ref({ id: undefined as number | undefined, name: "", description: "" });
const uploadMetadata = ref<AssetMetadata>({});
const qaImportMetadata = ref<AssetMetadata>({});
const uploadClassification = ref({ contentType: null as string | null, tags: [] as string[] });
const qaImportClassification = ref({ contentType: null as string | null, tags: [] as string[] });
const contentTypeOptions = ref<ClassificationOption[]>([]);
const knowledgeTagOptions = ref<ClassificationOption[]>([]);
const metadataFields = ref<KnowledgeMetadataField[]>([]);
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Used by the reserved metadata manager template block.
const metadataManagerVisible = ref(false);
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Used by the reserved metadata manager template block.
const canConfigureMetadata = computed(() => Boolean(activeBase.value?.id));

async function loadMetadataFields() {
  const kbId = activeBase.value?.id;
  if (!kbId) {
    metadataFields.value = [];
    return;
  }
  const { data } = await MetadataAPI.fields(kbId);
  metadataFields.value = data.data ?? [];
}

async function loadClassificationOptions() {
  const [types, tags] = await Promise.all([
    DictAPI.getInitDict("knowledge_content_type"),
    DictAPI.getInitDict("knowledge_tag"),
  ]);
  const mapOptions = (items: DictDataTable[]): ClassificationOption[] => items
    .filter((item) => item.dict_value != null && item.dict_label != null)
    .map((item) => ({ value: item.dict_value!, label: item.dict_label!, disabled: item.status !== 0 }));
  contentTypeOptions.value = mapOptions(types.data.data ?? []);
  knowledgeTagOptions.value = mapOptions(tags.data.data ?? []);
}

async function loadBases() {
  baseLoading.value = true;
  baseError.value = "";
  try {
    const { data } = await BaseAPI.list();
    bases.value = data.data ?? [];
    selectedBaseIds.value = selectedBaseIds.value.filter((id) => bases.value.some((base) => base.id === id));
    basesLoaded.value = true;
  } catch (error) {
    baseError.value = error instanceof Error ? `知识库加载失败：${error.message}` : "知识库加载失败，请重试";
  } finally {
    baseLoading.value = false;
  }
}

async function retryLoadBases() {
  await loadBases();
  await syncBaseFromRoute();
}

async function activateBase(base: KnowledgeBase) {
  searchForm.value = {};
  await Promise.all([loadClassificationOptions(), loadMetadataFields()]);
  replaceSearchParams({ kb_id: base.id!, page_no: 1, page_size: 10 });
  clearTableSelection();
  await getData();
}

async function syncBaseFromRoute() {
  if (!basesLoaded.value || requestedBaseId.value === null) return;
  const base = bases.value.find((item) => item.id === requestedBaseId.value);
  if (!base) {
    const query = { ...route.query };
    delete query.kb_id;
    await router.replace({ path: route.path, query });
    return;
  }
  await activateBase(base);
}

async function enterBase(base: KnowledgeBase) {
  await router.push({
    path: route.path,
    query: { ...route.query, kb_id: String(base.id) },
  });
}

function leaveBase() {
  const previousLocation = window.history.state?.back;
  if (typeof previousLocation === "string") {
    const previousRoute = router.resolve(previousLocation);
    if (previousRoute.path === route.path && previousRoute.query.kb_id == null) {
      router.back();
      return;
    }
  }

  const query = { ...route.query };
  delete query.kb_id;
  void router.replace({ path: route.path, query });
}

function openBaseForm(base?: KnowledgeBase) {
  baseForm.value = { id: base?.id, name: base?.name ?? "", description: base?.description ?? "" };
  baseDialogVisible.value = true;
}

async function submitBaseForm() {
  if (!baseForm.value.name.trim()) {
    ElMessage.warning("请输入知识库名称");
    return;
  }
  baseSubmitting.value = true;
  try {
    const body = { name: baseForm.value.name.trim(), description: baseForm.value.description.trim() || undefined };
    if (baseForm.value.id) await BaseAPI.update(baseForm.value.id, body);
    else await BaseAPI.create(body);
    baseDialogVisible.value = false;
    await loadBases();
  } finally {
    baseSubmitting.value = false;
  }
}

function handleBaseCommand(command: string, base: KnowledgeBase) {
  if (command !== "edit") return;
  openBaseForm(base);
}

async function handleDeleteBase(base: KnowledgeBase) {
  if (!base.id || deletingBaseId.value !== null) return;
  try {
    await ElMessageBox.confirm(
      `删除知识库「${base.name}」将永久删除其中的文档原件、问答对、切片、向量索引及相关配置，且无法恢复。确定继续吗？`,
      "永久删除知识库",
      { type: "warning", confirmButtonText: "永久删除", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }

  deletingBaseId.value = base.id;
  try {
    await BaseAPI.delete([base.id]);
    await loadBases();
  } finally {
    deletingBaseId.value = null;
  }
}

onMounted(async () => {
  await loadBases();
  await syncBaseFromRoute();
});

// 页面被 KeepAlive 缓存：切走时停轮询，切回时按已有 task_id 续上，卸载时兜底清理
onDeactivated(stopParsePolling);
onActivated(resumeParsePolling);
onUnmounted(stopParsePolling);

watch(requestedBaseId, (baseId, previousBaseId) => {
  if (baseId === null) {
    if (previousBaseId !== undefined && previousBaseId !== null) {
      searchForm.value = {};
      clearTableSelection();
      chunkDrawerVisible.value = false;
      chunkMaterial.value = null;
      handleCloseDialog();
      void loadBases();
    }
    return;
  }
  void syncBaseFromRoute();
});

const STAGE_OPTIONS = [
  { label: "待解析", value: "source" },
  { label: "已切片", value: "structured" },
  { label: "已发布", value: "published" },
] as const;

const STATUS_OPTIONS = [
  { label: "草稿", value: "draft" },
  { label: "待审核", value: "review" },
  { label: "已发布", value: "published" },
  { label: "已归档", value: "archived" },
] as const;

// 资产类型：一般文本材料 / 问答对（问答对也是一种入库素材，正文在 kb_qa）
type TagMeta = { type: "success" | "warning" | "info" | "danger" | "primary"; label: string };

const renderParseStatus = makeStatusFormatter<MaterialTable>({
  valueGetter: (row) => {
    if (normalizeAssetType(row.asset_type) === "qa") return "__not_applicable";
    return row.fail_reason ? "__failed" : row.stage ?? "source";
  },
  map: {
    source: { type: "info", text: "待解析" },
    ingested: { type: "primary", text: "解析中" },
    structured: { type: "success", text: "已切片" },
    published: { type: "success", text: "已发布" },
    __failed: { type: "danger", text: "解析失败" },
    __not_applicable: { type: "info", text: "不适用" },
  },
  fallback: { type: "info", text: "待解析" },
});

function formatParseStatus(row: MaterialTable) {
  if (normalizeAssetType(row.asset_type) === "qa" || row.fail_reason) {
    return renderParseStatus(row);
  }
  const stage = row.stage ?? "source";
  if (stage === "source" || stage === "ingested") {
    const isParsing = stage === "ingested";
    return h("span", { class: ["parse-status-indicator", isParsing && "is-parsing"] }, [
      h(isParsing ? Loading : Clock, { class: "parse-status-indicator__icon", "aria-hidden": "true" }),
      h("span", isParsing ? "解析中" : "待解析"),
    ]);
  }
  return renderParseStatus(row);
}

/** 解析状态：失败原因优先（后端解析失败会保留 stage=source 并写 fail_reason） */
function parseStateMeta(row?: MaterialTable): TagMeta {
  if (normalizeAssetType(row?.asset_type) === "qa") return { type: "info", label: "不适用" };
  if (row?.fail_reason) return { type: "danger", label: "解析失败" };
  const map: Record<string, TagMeta> = {
    source: { type: "info", label: "待解析" },
    ingested: { type: "primary", label: "解析中" },
    structured: { type: "success", label: "已切片" },
    published: { type: "success", label: "已发布" },
  };
  return map[row?.stage ?? ""] ?? { type: "info", label: "待解析" };
}

function statusTagType(v?: string): TagMeta {
  const map: Record<string, TagMeta> = {
    draft: { type: "info", label: "草稿" },
    review: { type: "warning", label: "待审核" },
    published: { type: "success", label: "已发布" },
    archived: { type: "primary", label: "已归档" },
  };
  return map[v ?? ""] ?? { type: "info", label: v ?? "-" };
}

function formatMetadata(values?: AssetMetadata): string {
  return Object.entries(values ?? {})
    .flatMap(([fieldCode, optionValues]) => {
      if (!optionValues.length) return [];
      const field = metadataFields.value.find((item) => item.field_code === fieldCode);
      const labels = optionValues.map((value) => field?.options.find((option) => option.value === value)?.label ?? value);
      return [`${field?.label ?? fieldCode}: ${labels.join("、")}`];
    })
    .join(" · ");
}

function classificationLabel(options: ClassificationOption[], value?: string | null): string {
  if (!value) return "—";
  return options.find((option) => option.value === value)?.label ?? value;
}

function formatClassificationTags(values?: string[]): string {
  return (values ?? []).map((value) => classificationLabel(knowledgeTagOptions.value, value)).join("、") || "—";
}

function metadataFormatter(row: MaterialTable) {
  const value = formatMetadata(row.metadata);
  return h("span", { title: value || "未标注" }, value || "—");
}

type MaterialSearchForm = {
  title?: string;
  source?: string;
  stage?: string;
  status?: string;
  created_id?: number;
  updated_id?: number;
  created_time?: string[];
  updated_time?: string[];
};

const searchForm = ref<MaterialSearchForm>({});
const showSearchBar = ref(true);
const searchBarRef = ref<InstanceType<typeof FaSearchBar> | null>(null);
const searchBarRules: Record<string, unknown> = {};

const materialSearchItems = computed<SearchFormItem[]>(() => [
  { label: "材料标题", key: "title", type: "input", placeholder: "请输入材料标题或问题", clearable: true, span: 6 },
  { label: "来源", key: "source", type: "input", placeholder: "来源或来源系统", clearable: true, span: 6 },
  { label: "解析状态", key: "stage", type: "select", props: { placeholder: "请选择解析状态", options: STAGE_OPTIONS, clearable: true }, span: 6 },
  { label: "审核状态", key: "status", type: "select", props: { placeholder: "请选择审核状态", options: STATUS_OPTIONS, clearable: true }, span: 6 },
]);

const faTableRef = ref<{ clearSelection: () => void } | null>(null);
const { selectedRows, selectedIds, batchDeleting, onTableSelectionChange } = useTableSelection<MaterialTable>();
/** 选中的文档来源 id（问答集容器没有文件解析链路） */
const selectedMaterialIds = computed(() =>
  selectedRows.value
    .filter((row) => row.material_kind !== "qa_collection")
    .map((row) => row.id)
    .filter((id): id is number => id != null)
);
const uploading = ref(false);
const parsing = ref(false);
const deletingMaterial = ref(false);
const deletingAsset = ref(false);
const updatingQaStatus = ref(false);
const chunkOperationText = ref<string | null>(null);
const uploadInputRef = ref<HTMLInputElement>();

// 问答对编辑 / 新增对话框（问答对正文在 kb_qa，与材料编辑表单不同）
const qaDialogVisible = ref(false);
const qaSaving = ref(false);
const qaSimilarText = ref("");
const qaEditing = reactive({
  id: 0,
  kb_id: 0,
  material_id: 0,
  question: "",
  answer: "",
  similar_questions: [] as string[],
    metadata: {} as AssetMetadata,
    content_type: null as string | null,
    tags: [] as string[],
  fail_reason: "",
});

// 问答对批量导入（含导入前预览）
const qaImportVisible = ref(false);
const qaImportMaterialId = ref<number | null>(null);
const qaImporting = ref(false);
const qaPreviewing = ref(false);
const qaImportFile = ref<File>();
const qaFileList = ref<UploadFiles>([]);
const qaPreview = ref<QAPairPreviewResult | null>(null);

// 文档上传前解析预览
const documentPreviewVisible = ref(false);
const documentPreviewing = ref(false);
const materialOperationLoading = computed(() =>
  baseSubmitting.value || deletingBaseId.value !== null || batchDeletingBases.value || uploading.value || parsing.value || batchDeleting.value ||
  deletingMaterial.value || deletingAsset.value || submitLoading.value || qaSaving.value || qaImporting.value ||
  assetUploading.value || updatingQaStatus.value || documentPreviewing.value || qaPreviewing.value ||
  Boolean(chunkOperationText.value)
);
const materialOperationText = computed(() => {
  if (chunkOperationText.value) return chunkOperationText.value;
  if (baseSubmitting.value) return "正在保存知识库信息，请稍候…";
  if (batchDeletingBases.value) return "正在批量删除知识库及其内容，请稍候…";
  if (deletingBaseId.value !== null) return "正在删除知识库，请稍候…";
  if (parsing.value) {
    const task = parseTask.value;
    return task ? `正在解析材料（${task.done}/${task.total}），请稍候…` : "正在解析材料，请稍候…";
  }
  if (documentPreviewing.value || qaPreviewing.value) return "正在读取并预览文件，请稍候…";
  if (uploading.value || assetUploading.value || qaImporting.value) return "正在上传资料，请稍候…";
  if (batchDeleting.value || deletingMaterial.value || deletingAsset.value) return "正在删除资料，请稍候…";
  if (submitLoading.value || qaSaving.value) return "正在保存修改，请稍候…";
  if (updatingQaStatus.value) return "正在更新问答状态，请稍候…";
  return "请稍候…";
});
const documentPreview = ref<ParsePreviewResult | null>(null);
const documentPreviewFile = ref<File>();
const documentPreviewError = ref("");
const documentPreviewIsPdf = ref(false);
const chunkDetailVisible = ref(false);
const chunkDetail = ref<ParsePreviewChunk | null>(null);

/**
 * 预览诊断：生效策略、结构分布、回退原因与去重。
 *
 * 后端未返回诊断字段（旧版本）时统一按旧行为兜底：策略回落 `legacy`、
 * 统计与回退为空、去重为 0 —— 不把缺字段显示成「0 块回退」这类误导性结论。
 */
const previewStrategy = computed(() => resolveChunkStrategy(documentPreview.value?.strategy));
const previewStrategyLabel = computed(() => chunkStrategyLabel(previewStrategy.value));
const previewStrategyHint = computed(() => chunkStrategyHint(previewStrategy.value));
const previewStrategyTagType = computed(() =>
  previewStrategy.value === "dynamic" ? "success" : "info",
);
const previewStructureCounts = computed(() =>
  structureCountEntries(documentPreview.value?.structure_counts),
);
const previewFallbackReasons = computed(() =>
  fallbackReasonEntries(documentPreview.value?.fallback_reasons),
);
const previewDeduplicatedCount = computed(() =>
  deduplicatedCountOf(documentPreview.value?.deduplicated_count),
);
const previewOcrPageNumbers = computed(() => [...new Set(documentPreview.value?.ocr_page_numbers ?? [])].sort((a, b) => a - b));
const previewOcrFailedPages = computed(() => [...new Set(documentPreview.value?.ocr_failed_pages ?? [])].sort((a, b) => a - b));
const previewOcrPageSet = computed(() => new Set(previewOcrPageNumbers.value));
function isOcrPage(page?: number | null): boolean {
  return page != null && previewOcrPageSet.value.has(page);
}
/** 去重口径随策略变化：动态策略走确定性去重，旧策略走相似度阈值近似去重 */
const previewDedupHint = computed(() =>
  previewStrategy.value === "dynamic"
    ? "按原文范围与分片序号确定性去重"
    : "按相似度阈值近似去重",
);
/** 切片规则说明随策略变化：动态策略不再按标题层级聚合正文 */
const previewChunkingDescription = computed(() => {
  const preview = documentPreview.value;
  const limits = `正文上限 ${(preview?.max_chars ?? 0).toLocaleString("zh-CN")} 字，块间重叠 ${Math.round((preview?.overlap_ratio ?? 0) * 100)}%`;
  const suffix = `标题路径和重叠上下文会额外附加。${limits}。`;
  return previewStrategy.value === "dynamic"
    ? `按页或章节分流：表格逐行成块、键值与实体按记录成块，其余正文按结构切分。${suffix}`
    : `切片按标题层级聚合；普通段落优先在句读边界拆分，表格按行分组并重复表头，代码块按行分组。${suffix}`;
});

function openQaCreateForMaterial(material: MaterialTable) {
  if (!material.id || !activeBase.value?.id) return;
  Object.assign(qaEditing, {
    id: 0,
    kb_id: activeBase.value.id,
    material_id: material.id,
    question: "",
    answer: "",
    similar_questions: [],
    metadata: {},
    content_type: null,
    tags: [],
    fail_reason: "",
  });
  qaSimilarText.value = "";
  qaDialogVisible.value = true;
}

function openQaImportForMaterial(material?: MaterialTable) {
  if (!activeBase.value?.id) return;
  qaImportMaterialId.value = material?.id ?? null;
  qaImportFile.value = undefined;
  qaFileList.value = [];
  qaPreview.value = null;
  qaImportMetadata.value = {};
  qaImportClassification.value = { contentType: null, tags: [] };
  qaImportVisible.value = true;
}

/** 关闭导入对话框并清空预览状态 */
function closeQaImport() {
  qaImportVisible.value = false;
  qaImportFile.value = undefined;
  qaFileList.value = [];
  qaPreview.value = null;
}

/** 选择文件后立即预览解析结果；换文件会让旧预览失效 */
async function onQaFileChange(uploadFile: UploadFile) {
  qaImportFile.value = uploadFile.raw;
  qaFileList.value = [uploadFile];
  qaPreview.value = null;
  if (!uploadFile.raw) return;
  if (uploadFile.raw.size > QA_UPLOAD_MAX_SIZE_MB * 1024 * 1024) {
    qaImportFile.value = undefined;
    qaFileList.value = [];
    ElMessage.warning(`文件大小不能超过 ${QA_UPLOAD_MAX_SIZE_MB}MB`);
    return;
  }
  qaPreviewing.value = true;
  try {
    const fd = new FormData();
    fd.append("file", uploadFile.raw);
    fd.append("kb_id", String(activeBase.value?.id ?? ""));
    if (qaImportMaterialId.value) fd.append("material_id", String(qaImportMaterialId.value));
    const { data } = await QAPairAPI.preview(fd);
    qaPreview.value = data.data;
  } catch (error) {
    // 请求拦截器已统一提示错误，此处只记录日志，避免事件处理器里的未捕获 Promise
    console.error("[问答对导入预览失败]", error);
  } finally {
    qaPreviewing.value = false;
  }
}

function onQaFileRemove() {
  qaImportFile.value = undefined;
  qaFileList.value = [];
  qaPreview.value = null;
}

async function downloadQaTemplate(kind: "excel" | "txt") {
  try {
    const res = kind === "excel" ? await QAPairAPI.templateExcel(activeBase.value?.id) : await QAPairAPI.templateTxt();
    const blob = res.data instanceof Blob ? res.data : new Blob([res.data]);
    download.saveAs(blob, kind === "excel" ? "kb_qa_template.xlsx" : "kb_qa_template.txt");
  } catch {
    ElMessage.error("模板下载失败");
  }
}

async function submitQaImport() {
  if (!qaImportFile.value || !activeBase.value?.id) return;
  if (!qaPreview.value?.items.length) {
    ElMessage.warning("没有可导入的问答对，请先选择文件并预览");
    return;
  }
  qaImporting.value = true;
  try {
    const fd = new FormData();
    fd.append("file", qaImportFile.value);
    fd.append("kb_id", String(activeBase.value.id));
    if (qaImportMaterialId.value) fd.append("material_id", String(qaImportMaterialId.value));
    fd.append("metadata", JSON.stringify(qaImportMetadata.value));
    fd.append("metadata", JSON.stringify(qaImportMetadata.value));
    const { data } = await QAPairAPI.import(fd, {
      content_type: qaImportClassification.value.contentType,
      tags: qaImportClassification.value.tags,
      material_id: qaImportMaterialId.value ?? undefined,
    });
    const result = data.data;
    const errHint = result?.errors?.length ? `，${result.errors.length} 行解析失败` : "";
    ElMessage.success(`导入完成：新增 ${result?.created ?? 0} 条${errHint}（待发布）`);
    closeQaImport();
    if (chunkDrawerVisible.value && chunkMaterial.value?.id === qaImportMaterialId.value) await chunkDrawerRef.value?.refreshQA();
    await refreshData();
  } finally {
    qaImporting.value = false;
  }
}

/** 后台解析任务：提交后立即返回，前端轮询进度；页面被 KeepAlive 缓存时定时器须释放/恢复 */
const parseTask = ref<ParseTaskStatus | null>(null);
let parsePollTimer: ReturnType<typeof setInterval> | null = null;
let parsePollErrorCount = 0;
const PARSE_POLL_INTERVAL_MS = 1500;
const PARSE_POLL_MAX_ERRORS = 5;

function stopParsePolling() {
  if (parsePollTimer !== null) {
    clearInterval(parsePollTimer);
    parsePollTimer = null;
  }
}

async function pollParseTask(kbId: number, scopeLabel: string) {
  const taskId = parseTask.value?.task_id;
  if (!taskId) {
    stopParsePolling();
    return;
  }
  try {
    const { data } = await ParseAPI.task(taskId, kbId);
    const state = data.data;
    if (!state) return;
    parsePollErrorCount = 0;
    parseParseTaskState(state, scopeLabel);
  } catch {
    parsePollErrorCount += 1;
    if (parsePollErrorCount >= PARSE_POLL_MAX_ERRORS) {
      stopParsePolling();
      parsing.value = false;
      parseTask.value = null;
      ElMessage.error("解析进度查询失败，请稍后手动刷新列表查看结果");
    }
  }
}

/** 统一处理任务状态：未结束则继续轮询，结束则收口并刷新列表 */
function parseParseTaskState(state: ParseTaskStatus, scopeLabel: string) {
  parseTask.value = state;
  if (state.status === "running") return;
  stopParsePolling();
  parsing.value = false;
  void refreshData();
  if (state.status === "failed") {
    ElMessage.error(`解析失败（${scopeLabel}）：${state.error ?? "后台任务异常"}`);
    parseTask.value = null;
    return;
  }
  const failed = state.failed ?? 0;
  if (failed > 0) {
    ElMessage.warning(
      `解析完成（${scopeLabel}）：成功 ${state.success ?? 0} 条，失败 ${failed} 条，失败原因可在列表「解析失败」提示或材料详情中查看`
    );
  } else {
    ElMessage.success(`解析完成（${scopeLabel}）：成功 ${state.success ?? 0} 条`);
  }
  parseTask.value = null;
}

function startParsePolling(kbId: number, scopeLabel: string) {
  stopParsePolling();
  parsePollErrorCount = 0;
  // 页面切回（onActivated）时若任务仍在运行，按已有 task_id 续上轮询
  parsePollTimer = setInterval(() => void pollParseTask(kbId, scopeLabel), PARSE_POLL_INTERVAL_MS);
}

function resumeParsePolling() {
  const state = parseTask.value;
  const kbId = state?.kb_id;
  if (state?.status === "running" && kbId && parsePollTimer === null) {
    startParsePolling(kbId, "后台解析");
  }
}

/** 文档原件允许的扩展名（与后端 core/formats.KNOWLEDGE_FILE_EXTENSIONS 保持一致） */
const DOCUMENT_UPLOAD_EXTS = DOCUMENT_FILE_EXTENSIONS;
/** 文档文件选择器 accept 取值，与 DOCUMENT_UPLOAD_EXTS 保持一致 */
const DOCUMENT_UPLOAD_ACCEPT = acceptOf(DOCUMENT_UPLOAD_EXTS);
/** 文档格式提示文案（展示在文件选择器说明里） */
const DOCUMENT_EXT_LABEL = DOCUMENT_UPLOAD_EXTS.map((ext) => ext.toUpperCase()).join("、");
/** 问答对批量导入允许的扩展名（与后端 qa_import 支持的 .xlsx/.xlsm/.txt 保持一致） */
const QA_UPLOAD_EXTS = QA_FILE_EXTENSIONS;
/** 问答对导入文件选择器 accept 取值，与 QA_UPLOAD_EXTS 保持一致 */
const QA_UPLOAD_ACCEPT = acceptOf(QA_UPLOAD_EXTS);
/** 问答对导入格式提示文案（展示在文件选择器说明里） */
const QA_EXT_LABEL = QA_UPLOAD_EXTS.map((ext) => ext.toUpperCase()).join("、");
/** 图片附件允许的扩展名（与后端 core/formats.KNOWLEDGE_IMAGE_EXTENSIONS 保持一致，独立于文档解析白名单） */
const IMAGE_EXT_LABEL = IMAGE_FILE_EXTENSIONS.map((ext) => ext.toUpperCase()).join("、");
/** 单文件大小上限（MB），与后端 settings.MAX_FILE_SIZE 默认值一致 */
const QA_UPLOAD_MAX_SIZE_MB = 10;

const chunkDrawerVisible = ref(false);
const chunkMaterial = ref<MaterialTable | null>(null);
const chunkDrawerRef = ref<InstanceType<typeof ChunkDrawer> | null>(null);
const chunkDrawerInitialTab = ref<"chunks" | "qa">("chunks");

function openChunkDrawer(row: MaterialTable, tab: "chunks" | "qa" = "chunks") {
  // 独立问答行没有内容单元归属；问答集父材料则应允许打开抽屉查看关联 QA。
  if (!canOpenContentUnits(row)) return;
  chunkMaterial.value = row;
  chunkDrawerInitialTab.value = tab;
  chunkDrawerVisible.value = true;
}

/**
 * 删除单行：按行自身的 (asset_type, id) 定位。
 * 两表主键空间独立，数字 id 可能在两表同时存在 —— 不能用 id 反查行再判断类型。
 */
async function deleteRow(row: MaterialTable) {
  const id = row.id;
  if (id == null) return;
  const title = row.title ?? row.question ?? "";
  const isQa = normalizeAssetType(row.asset_type) === "qa";
  try {
    await confirmDelete(
      isQa
        ? `确定删除问答「${title}」吗？其向量会一并清理。`
        : `确定删除「${title}」吗？其切片、QA 问答及向量都会一并清理。`
    );
  } catch {
    return;
  }
  deletingMaterial.value = true;
  try {
    if (isQa) await QAPairAPI.delete([id]);
    else await MaterialAPI.deleteMaterial([id]);
    faTableRef.value?.clearSelection();
    await refreshRemove();
  } finally {
    deletingMaterial.value = false;
  }
}

function toggleBaseSelection(id: number, checked: string | number | boolean) {
  selectedBaseIds.value = checked
    ? [...new Set([...selectedBaseIds.value, id])]
    : selectedBaseIds.value.filter((selectedId) => selectedId !== id);
}

function toggleAllBaseSelection(checked: string | number | boolean) {
  selectedBaseIds.value = checked ? bases.value.map((base) => base.id) : [];
}

async function handleBatchDeleteBases() {
  const ids = selectedBaseIds.value.filter((id) => bases.value.some((base) => base.id === id));
  if (ids.length === 0 || batchDeletingBases.value || deletingBaseId.value !== null) return;
  const names = bases.value.filter((base) => ids.includes(base.id)).map((base) => base.name);
  try {
    await ElMessageBox.confirm(
      `将永久删除选中的 ${ids.length} 个知识库及其全部文档原件、问答对、切片、向量索引和相关配置，且无法恢复。\n\n${names.join("、")}\n\n确定继续吗？`,
      "批量永久删除知识库",
      { type: "warning", confirmButtonText: `永久删除 ${ids.length} 个知识库`, cancelButtonText: "取消" },
    );
  } catch {
    return;
  }

  batchDeletingBases.value = true;
  try {
    await BaseAPI.delete(ids);
    selectedBaseIds.value = [];
    await loadBases();
  } finally {
    batchDeletingBases.value = false;
  }
}

/** 发布 / 下线问答对 */
async function handleQaSetStatus(ids: number[], status: "review" | "archived") {
  updatingQaStatus.value = true;
  try {
    await QAPairAPI.setStatus(ids, status);
    ElMessage.success(status === "review" ? "已提交审核" : "已下线");
    await refreshData();
  } finally {
    updatingQaStatus.value = false;
  }
}

/** 打开问答对编辑对话框 */
function openQaEdit(row: MaterialTable) {
  Object.assign(qaEditing, {
    id: row.id!,
    kb_id: activeBase.value?.id ?? 0,
    material_id: row.material_id ?? 0,
    question: row.question ?? row.title ?? "",
    answer: row.answer ?? "",
    similar_questions: row.similar_questions ?? [],
    metadata: row.metadata ?? {},
    content_type: row.content_type ?? null,
    tags: row.tags ?? [],
    fail_reason: row.fail_reason ?? "",
  });
  qaSimilarText.value = (row.similar_questions ?? []).join("; ");
  qaDialogVisible.value = true;
}

function openQaEditFromUnit(row: QAPairTable) {
  Object.assign(qaEditing, {
    id: row.id,
    kb_id: row.kb_id,
    material_id: row.material_id ?? 0,
    question: row.question,
    answer: row.answer,
    similar_questions: row.similar_questions ?? [],
    metadata: row.metadata ?? {},
    content_type: row.content_type ?? null,
    tags: row.tags ?? [],
    fail_reason: row.fail_reason ?? "",
  });
  qaSimilarText.value = (row.similar_questions ?? []).join("; ");
  qaDialogVisible.value = true;
}

async function deleteQaUnit(row: QAPairTable) {
  try {
    await confirmDelete(`确定删除问答「${row.question}」吗？其向量会一并清理。`);
  } catch {
    return;
  }
  deletingMaterial.value = true;
  try {
    await QAPairAPI.delete([row.id]);
    ElMessage.success("问答已删除");
    if (chunkDrawerVisible.value) {
      await chunkDrawerRef.value?.refreshQA();
    }
    await refreshData();
  } finally {
    deletingMaterial.value = false;
  }
}

/** 保存问答对（新增 / 编辑共用） */
async function submitQaForm() {
  const form = qaEditing;
  if (!form.question.trim() || !form.answer.trim()) {
    ElMessage.warning("问题和答案不能为空");
    return;
  }
  const similarQuestions = qaSimilarText.value
    .split(/[;；,，]/)
    .map((s: string) => s.trim())
    .filter(Boolean);
  qaSaving.value = true;
  try {
    if (form.id) {
      await QAPairAPI.update(form.id, {
        question: form.question,
        answer: form.answer,
        similar_questions: similarQuestions,
        metadata: form.metadata,
        content_type: form.content_type,
        tags: form.tags,
      });
      ElMessage.success("问答已更新");
    } else {
      await QAPairAPI.create({
        kb_id: form.kb_id,
        material_id: form.material_id,
        question: form.question,
        answer: form.answer,
        similar_questions: similarQuestions,
        source: "manual",
        metadata: form.metadata,
        content_type: form.content_type,
        tags: form.tags,
      });
      ElMessage.success("问答已新增（待发布）");
    }
    qaDialogVisible.value = false;
    if (chunkDrawerVisible.value && chunkMaterial.value?.id === form.material_id) await chunkDrawerRef.value?.refreshQA();
    await refreshData();
  } finally {
    qaSaving.value = false;
  }
}

async function handleReparse(row: MaterialTable) {
  // 问答对没有解析链路，不允许触发重新解析
  if (normalizeAssetType(row.asset_type) === "qa") return;
  try {
    await ElMessageBox.confirm(
      "重新解析会清空该材料现有切片并重建，解析完成后审核状态回到「待审核」。确定继续吗？",
      "重新解析",
      { type: "warning", confirmButtonText: "重新解析", cancelButtonText: "取消" }
    );
  } catch {
    return;
  }
  await runParse([row.id!], row.title ?? "");
}

async function runParse(ids: number[] | undefined, scopeLabel: string) {
  const kbId = activeBase.value?.id;
  if (!kbId || !ids?.length) return;
  if (parseTask.value?.status === "running") {
    ElMessage.info("已有解析任务在运行，请等待完成后再提交");
    return;
  }
  parsing.value = true;
  try {
    const { data } = await ParseAPI.submit({ kb_id: kbId, ids });
    const state = data.data;
    if (!state) {
      throw new Error("未返回任务状态");
    }
    parseTask.value = state;
    if (state.status === "running") {
      ElMessage.info(`解析任务已提交（${scopeLabel}），后台处理中`);
      startParsePolling(kbId, scopeLabel);
      return;
    }
    parseParseTaskState(state, scopeLabel);
  } catch (error) {
    // 提交请求可能已被后端接收，不能再自动调用同步接口重复解析。
    console.error("[后台解析任务提交失败]", error);
    parsing.value = false;
    ElMessage.error("解析任务提交失败，请刷新列表确认任务状态后重试");
  }
}

async function handleParsePending() {
  const kbId = activeBase.value?.id;
  if (!kbId) return;
  const ids: number[] = [];
  let pageNo = 1;
  let total: number;
  do {
    // 只解析一般文本材料：问答对没有解析阶段，混进来会被后端直接跳过
    const { data } = await MaterialAPI.pageMaterial({
      kb_id: kbId,
      page_no: pageNo,
      page_size: 100,
      stage: "source",
      asset_type: "material",
    });
    const page = data.data;
    ids.push(...(page?.items ?? []).map((item) => item.id).filter((id): id is number => id != null));
    total = page?.total ?? 0;
    pageNo += 1;
  } while (ids.length < total);
  if (!ids.length) {
    ElMessage.info("当前知识库没有待解析材料");
    return;
  }
  try {
    await ElMessageBox.confirm(
      `将解析当前知识库 ${ids.length} 条「待解析」材料（其他知识库不受影响）。解析会调用 Embedding 服务并产生费用，确定继续吗？`,
      "解析待处理材料",
      { type: "info", confirmButtonText: "开始解析", cancelButtonText: "取消" }
    );
  } catch {
    return;
  }
  await runParse(ids, `当前知识库待处理 ${ids.length} 条`);
}

async function handleParseSelected() {
  // 解析只作用于一般文本材料，问答对在选中集里会被自动剔除
  const ids = selectedMaterialIds.value;
  if (ids.length === 0) {
    ElMessage.info("选中的均为问答对，问答对无需解析");
    return;
  }
  try {
    await ElMessageBox.confirm(
      `将解析选中的 ${ids.length} 条材料，已有切片会被重建。确定继续吗？`,
      "解析选中材料",
      { type: "warning", confirmButtonText: "开始解析", cancelButtonText: "取消" }
    );
  } catch {
    return;
  }
  await runParse(ids, `选中 ${ids.length} 条`);
}

/** 切片数单元格：有切片时可点击直达切片预览（问答对无文档切片，只做文本展示） */
function chunkCountFormatter(row: MaterialTable) {
  const count = row.chunk_count ?? 0;
  return h(
    "a",
    {
      class: "chunk-count-link",
      onClick: (e: MouseEvent) => {
        e.stopPropagation();
        openChunkDrawer(row);
      },
    },
    String(count)
  );
}

function qaCountFormatter(row: MaterialTable) {
  return h(
    "a",
    {
      class: "chunk-count-link",
      title: "查看该材料下的 QA 问答",
      onClick: (event: MouseEvent) => {
        event.stopPropagation();
        openChunkDrawer(row, "qa");
      },
    },
    String(row.qa_count ?? 0)
  );
}

/** 截断预览文本（表格单元格用） */
function previewText(content?: string, limit = 120): string {
  const text = (content ?? "").replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text || "—";
}

function openChunkDetail(chunk: ParsePreviewChunk) {
  chunkDetail.value = chunk;
  chunkDetailVisible.value = true;
}

async function copyChunkDetail() {
  if (!chunkDetail.value) return;
  try {
    await navigator.clipboard.writeText(chunkDetail.value.content ?? "");
    ElMessage.success("切片内容已复制");
  } catch (error) {
    console.error("[知识库切片内容复制失败]", error);
    ElMessage.error("复制失败，请手动选择内容");
  }
}

function buildRowActions(
  row: MaterialTable,
  ctx: {
    onDetail: (id: number) => void;
    onEdit: (id: number) => void;
    onDelete: (row: MaterialTable) => void;
  }
): TableOperationAction[] {
  // 问答对：正文在 kb_qa，走 QA 自己的编辑/发布/下线/删除，与材料操作不同
  if (normalizeAssetType(row.asset_type) === "qa") {
    const actions: TableOperationAction[] = [
      { key: "qa-edit", label: "编辑", artType: "edit", icon: "ri:edit-2-line", run: () => openQaEdit(row) },
    ];
    if (row.status === "published") {
      actions.push({
        key: "qa-archive",
        label: "下线",
        artType: "more",
        icon: "ri:download-2-line",
        run: () => void handleQaSetStatus([row.id!], "archived"),
      });
    } else if (row.status === "draft" || row.status === "archived") {
      actions.push({
        key: "qa-submit-review",
        label: "提交审核",
        artType: "more",
        icon: "ri:send-plane-line",
        run: () => void handleQaSetStatus([row.id!], "review"),
      });
    }
    actions.push({
      key: "qa-delete",
      label: "删除",
      artType: "delete",
      icon: "ri:delete-bin-4-line",
      run: () => ctx.onDelete(row),
    });
    return actions;
  }

  return [
    { key: "detail", label: "详情", artType: "view", run: () => ctx.onDetail(row.id!) },
    {
      key: "chunks",
      label: "内容单元",
      artType: "view",
      icon: "ri:file-list-3-line",
      iconColor: "var(--el-color-primary)",
      disabled: !(row.chunk_count ?? 0) && !(row.qa_count ?? 0),
      run: () => openChunkDrawer(row, row.material_kind === "qa_collection" ? "qa" : "chunks"),
    },
    { key: "edit", label: "编辑", artType: "edit", icon: "ri:edit-2-line", run: () => ctx.onEdit(row.id!) },
    {
      key: "reparse",
      label: "重新解析",
      artType: "more",
      icon: "ri:refresh-line",
      disabled: row.material_kind === "qa_collection",
      run: () => void handleReparse(row),
    },
    { key: "delete", label: "删除", artType: "delete", icon: "ri:delete-bin-4-line", run: () => ctx.onDelete(row) },
  ];
}

function formatOperation(row: MaterialTable, ctx: Parameters<typeof buildRowActions>[1]) {
  return renderTableOperationCell(buildRowActions(row, ctx), {
    wrapperClass: "inline-flex items-center justify-center gap-1 whitespace-nowrap",
  });
}

const detailFormData = ref<MaterialTable>({} as MaterialTable);
const materialDetailItems: import("@/components/display/fa-descriptions/index.vue").DescriptionsItem[] = [
  { label: "材料标题", prop: "title", span: 2 },
  { label: "内容类型", prop: "content_type", slot: "content_type", span: 1 },
  { label: "责任人", prop: "owner", span: 1 },
  { label: "来源", prop: "source", span: 1 },
  { label: "版本", prop: "version", span: 1 },
  { label: "知识标签", prop: "tags", slot: "tags", span: 1 },
  { label: "自定义字段", prop: "metadata", slot: "metadata", span: 2 },
  { label: "解析状态", prop: "stage", slot: "stage", span: 1 },
  { label: "切片数", prop: "chunk_count", span: 1 },
  { label: "审核状态", prop: "status", slot: "status", span: 1 },
  { label: "是否脱敏", prop: "desensitized", span: 1, tag: { map: { true: { type: "success", text: "是" }, false: { type: "info", text: "否" } } } },
  { label: "原始文件", prop: "source_file", slot: "source_file", span: 2 },
  { label: "SHA256", prop: "sha256", span: 2 },
  { label: "生效日期", prop: "effective_date", span: 1 },
  { label: "失效日期", prop: "expire_date", span: 1 },
  { label: "失败原因", prop: "fail_reason", span: 2 },
  { label: "备注", prop: "description", span: 2 },
  { label: "创建时间", prop: "created_time", span: 1 },
  { label: "更新时间", prop: "updated_time", span: 1 },
];

const initialFormData: MaterialForm = {
  id: undefined,
  title: undefined,
  category_id: undefined,
  content_type: null,
  tags: [],
  metadata: {},
  owner: undefined,
  source: undefined,
  version: undefined,
  effective_date: undefined,
  expire_date: undefined,
  description: undefined,
};
const formData = ref<MaterialForm>({ ...initialFormData });
const materialContentType = computed({
  get: () => formData.value.content_type ?? null,
  set: (value: string | null) => { formData.value.content_type = value; },
});
const materialTags = computed({
  get: () => formData.value.tags ?? [],
  set: (value: string[]) => { formData.value.tags = value; },
});
const rules = computed(() => ({
  title: [{ required: true, message: "请输入材料标题", trigger: "blur" }],
}));
const dataFormRef = ref<InstanceType<typeof FaForm> | null>(null);
const formRenderKey = ref(0);

const materialDialogFormItems = computed<FormItem[]>(() => [
  { label: "材料标题", key: "title", type: "input", span: 24, props: { placeholder: "请输入材料标题", maxlength: 255, showWordLimit: true } },
  { label: "责任人", key: "owner", type: "input", span: 12, props: { placeholder: "责任人/归属人", maxlength: 64 } },
  { label: "来源", key: "source", type: "input", span: 12, props: { placeholder: "来源或来源系统", maxlength: 32, clearable: true } },
  { label: "版本", key: "version", type: "input", span: 24, props: { placeholder: "如 v1.0", maxlength: 32 } },
  { label: "生效日期", key: "effective_date", type: "datePicker", span: 12, props: { type: "datetime", valueFormat: "YYYY-MM-DD HH:mm:ss", placeholder: "请选择生效日期" } },
  { label: "失效日期", key: "expire_date", type: "datePicker", span: 12, props: { type: "datetime", valueFormat: "YYYY-MM-DD HH:mm:ss", placeholder: "请选择失效日期" } },
  { label: "备注", key: "description", type: "input", span: 24, props: { type: "textarea", rows: 3, maxlength: 500, showWordLimit: true, placeholder: "请输入备注" } },
]);

const { dialogVisible } = useCrudDialog();
const { submitLoading, handleCloseDialog, handleOpenDialog, handleSubmit } = useCrudForm<MaterialForm>({
  formData,
  initialFormData,
  dialogVisible,
  dataFormRef,
  formRenderKey,
  detailApi: MaterialAPI.detailMaterial,
  updateApi: MaterialAPI.updateMaterial,
  titles: { update: "修改材料", detail: "材料详情" },
  detailFormData,
  onUpdateSuccess: async () => { await refreshUpdate(); },
});

function triggerUpload() {
  uploadInputRef.value?.click();
}

/** 关闭文档预览并清空预览状态 */
function closeDocumentPreview() {
  documentPreviewVisible.value = false;
  documentPreview.value = null;
  documentPreviewFile.value = undefined;
  documentPreviewError.value = "";
  documentPreviewIsPdf.value = false;
}

/* ───────────────────────── 图片 / 附件区 ───────────────────────── */

/** 图片白名单（独立于文档解析白名单） */
const imageAccept = acceptOf(IMAGE_FILE_EXTENSIONS);
/** 材料详情当前展示的图片/附件 */
const materialAssets = ref<AssetImage[]>([]);
const assetLoading = ref(false);
const assetUploading = ref(false);
/** ElUpload 实例：上传后清空内部文件列表，保证同一文件可再次选择 */
const assetUploadRef = ref<InstanceType<typeof ElUpload> | null>(null);

/** ElImage 预览列表：直接用后端给的稳定完整 URL */
const materialAssetPreviewList = computed(() => materialAssets.value.map((asset) => asset.file_url));

function materialAssetPreviewIndex(asset: AssetImage): number {
  return materialAssets.value.findIndex((item) => item.asset_id === asset.asset_id);
}

/** 加载材料的图片/附件（可见性继承材料权限） */
async function loadMaterialAssets(materialId: number) {
  assetLoading.value = true;
  try {
    const { data } = await AssetAPI.listAssets(materialId);
    materialAssets.value = data.data ?? [];
  } catch (error) {
    console.error("[知识库图片附件加载失败]", error);
    materialAssets.value = [];
  } finally {
    assetLoading.value = false;
  }
}

/** 手动上传图片附件：作为材料级附件保存（不参与向量化） */
async function onAssetFileChange(uploadFile: UploadFile) {
  const raw = uploadFile.raw;
  if (!raw) return;
  const materialId = detailFormData.value.id;
  if (!materialId) {
    ElMessage.warning("未找到材料，无法上传图片");
    return;
  }
  if (!isAllowedFileExtension(raw.name, IMAGE_FILE_EXTENSIONS)) {
    ElMessage.warning(`仅支持 ${IMAGE_EXT_LABEL} 格式`);
    return;
  }
  assetUploading.value = true;
  try {
    const fd = new FormData();
    fd.append("file", raw);
    fd.append("material_id", String(materialId));
    await AssetAPI.uploadAsset(fd);
    ElMessage.success("图片已上传");
    await loadMaterialAssets(materialId);
  } finally {
    assetUploading.value = false;
    // 清空内部文件列表，保证同一张图可以再次选择上传
    assetUploadRef.value?.clearFiles();
  }
}

/** 删除图片附件（后端同步删除对象存储中的对象） */
async function removeMaterialAsset(asset: AssetImage) {
  try {
    await ElMessageBox.confirm(
      "删除后该图片将从材料与切片中移除，且无法恢复。确定删除吗？",
      "删除图片",
      { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消" }
    );
  } catch {
    return;
  }
  deletingAsset.value = true;
  try {
    await AssetAPI.deleteAsset([asset.asset_id]);
    ElMessage.success("图片已删除");
    const materialId = detailFormData.value.id;
    if (materialId) await loadMaterialAssets(materialId);
  } finally {
    deletingAsset.value = false;
  }
}

/** 打开材料详情并同步加载图片/附件 */
async function openMaterialDetail(id: number) {
  await handleOpenDialog("detail", id);
  materialAssets.value = [];
  if (id) await loadMaterialAssets(id);
}

/**
 * 选择文档后先请求解析预览（不入库），用户确认后才真正上传。
 * 预览失败时不上传，避免绕过用户要求的确认步骤。
 */
async function handleUploadFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // 选择后立即重置输入框，保证同一文件再次选择仍能触发 change（失败后可重试）
  input.value = "";
  if (!file) return;
  uploadMetadata.value = {};
  uploadClassification.value = { contentType: null, tags: [] };
  documentPreview.value = null;
  documentPreviewFile.value = undefined;
  documentPreviewError.value = "";
  documentPreviewIsPdf.value = file.name.toLowerCase().endsWith(".pdf");
  if (!activeBase.value?.id) {
    ElMessage.warning("请先进入知识库");
    return;
  }
  if (!isAllowedFileExtension(file.name, DOCUMENT_UPLOAD_EXTS)) {
    ElMessage.warning(`仅支持 ${DOCUMENT_EXT_LABEL} 格式`);
    return;
  }
  try {
    const { data: limits } = await MaterialAPI.uploadLimits();
    const maxSizeBytes = limits.data.max_size_bytes;
    if (file.size > maxSizeBytes) {
      const maxSizeMb = maxSizeBytes / (1024 * 1024);
      ElMessage.warning(`文件大小不能超过 ${maxSizeMb} MB`);
      return;
    }
    documentPreviewVisible.value = true;
    documentPreviewing.value = true;
    const fd = new FormData();
    fd.append("file", file);
    const { data } = await ParseAPI.preview(fd);
    documentPreview.value = data.data;
    documentPreviewFile.value = file;
    documentPreviewVisible.value = true;
  } catch (error) {
    console.error("[文档解析预览失败]", error);
    if (documentPreviewVisible.value) {
      documentPreviewError.value = previewErrorMessage(error);
    }
  } finally {
    documentPreviewing.value = false;
  }
}

function previewErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null) {
    const response = "response" in error ? error.response : error;
    if (typeof response === "object" && response !== null && "data" in response) {
      const body = response.data;
      if (typeof body === "object" && body !== null && "msg" in body && typeof body.msg === "string") {
        return body.msg;
      }
    }
    if ("message" in error && typeof error.message === "string" && error.message) return error.message;
  }
  return "请检查文件后重试。";
}

/** 文档预览确认后入库 */
async function confirmDocumentUpload() {
  const file = documentPreviewFile.value;
  if (!file) return;
  const created = await uploadDocument(file);
  if (!created) return;
  try {
    await ElMessageBox.confirm(
      "上传成功。是否立即解析生成切片？解析会调用 Embedding 服务并产生少量费用，也可以稍后点「解析待处理」批量处理。",
      "立即解析",
      { type: "success", confirmButtonText: "立即解析", cancelButtonText: "稍后" }
    );
  } catch {
    ElMessage.success("上传成功，已登记台账");
    return;
  }
  if (created.id) await runParse([created.id], created.title ?? "新材料");
}

/** 真正上传文档原件并登记台账 */
async function uploadDocument(file: File) {
  const kbId = activeBase.value?.id;
  if (!kbId) return null;
  uploading.value = true;
  try {
    const fd = new FormData();
    fd.append("kb_id", String(kbId));
    fd.append("file", file);
    fd.append("title", file.name.replace(/\.[^.]+$/, ""));
    fd.append("metadata", JSON.stringify(uploadMetadata.value));
    fd.append("content_type", uploadClassification.value.contentType ?? "");
    fd.append("tags", JSON.stringify(uploadClassification.value.tags));
    const { data } = await MaterialAPI.uploadMaterial(fd);
    closeDocumentPreview();
    await refreshCreate();
    return data.data;
  } catch (error) {
    // 后端拒绝（格式/大小/SHA256 重复）、列表刷新失败与网络错误已由请求拦截器统一弹出提示，
    // 此处只记录日志，避免原生事件处理器的未捕获 Promise 冒泡为组件渲染异常。
    console.error("[知识材料上传流程失败]", error);
    return null;
  } finally {
    uploading.value = false;
  }
}

function clearTableSelection() {
  faTableRef.value?.clearSelection();
  selectedRows.value = [];
}

const {
  columns,
  columnChecks,
  data,
  error,
  loading,
  pagination,
  getData,
  replaceSearchParams,
  resetSearchParams,
  handleSizeChange,
  handleCurrentChange,
  refreshData,
  refreshCreate,
  refreshUpdate,
  refreshRemove,
} = useTable({
  core: {
    apiFn: (params: MaterialPageQuery) => {
      if (!activeBase.value?.id) {
        return Promise.resolve({ data: { items: [], total: 0, page_no: 1, page_size: 10, has_next: false } });
      }
      return MaterialAPI.pageMaterial({
        ...params,
        kb_id: activeBase.value.id,
        asset_type: "material",
        order_by: JSON.stringify([{ created_time: "desc" }, { id: "desc" }]),
      });
    },
    apiParams: { page_no: 1, page_size: 10, kb_id: 0 },
    immediate: false,
    columnsFactory: resolveStatusColumns<MaterialTable>(() => [
      { type: "selection", width: 48, fixed: "left" },
      { type: "globalIndex", width: 56, label: "序号" },
      { prop: "material_kind", label: "来源类型", width: 110, formatter: (row: MaterialTable) => row.material_kind === "qa_collection" ? "问答集" : "文档" },
      { prop: "title", label: "材料名称", minWidth: 180, showOverflowTooltip: true },
      { prop: "content_type", label: "内容类型", width: 130, formatter: (row: MaterialTable) => classificationLabel(contentTypeOptions.value, row.content_type) },
      { prop: "tags", label: "知识标签", minWidth: 150, formatter: (row: MaterialTable) => formatClassificationTags(row.tags) },
      { prop: "metadata", label: "自定义字段", minWidth: 190, formatter: metadataFormatter },
      { prop: "source", label: "来源", width: 90 },
      {
        prop: "stage",
        label: "解析状态",
        width: 110,
        formatter: formatParseStatus,
      },
      { prop: "chunk_count", label: "切片", width: 80, align: "center", formatter: chunkCountFormatter },
      { prop: "qa_count", label: "QA", width: 70, align: "center", formatter: qaCountFormatter },
      {
        prop: "status",
        label: "审核状态",
        width: 110,
        status: {
          draft: { type: "info", text: "草稿" },
          review: { type: "warning", text: "待审核" },
          published: { type: "success", text: "已发布" },
          archived: { type: "primary", text: "已归档" },
        },
      },
      { prop: "owner", label: "责任人", width: 100, showOverflowTooltip: true },
      { prop: "created_time", label: "上传时间", width: 150, showOverflowTooltip: true },
      { prop: "operation", label: "操作", width: 200, fixed: "right", align: "center", formatter: (row: MaterialTable) => formatOperation(row, opCtx) },
    ]),
  },
});

async function submitMaterialForm() {
  await handleSubmit();
}

async function handleSearchBarSearch(params: MaterialSearchForm) {
  await searchBarRef.value?.validate?.();
  replaceSearchParams({ ...params });
  await getData();
}

async function onResetSearch() {
  searchForm.value = {};
  await resetSearchParams();
}

async function handleBatchDelete() {
  const rows = selectedRows.value;
  if (rows.length === 0) return;
  try {
    await confirmBatchDelete(
      rows.length,
      rows.map((r) => String(r.title ?? r.question ?? r.id))
    );
  } catch {
    return;
  }
  batchDeleting.value = true;
  try {
    // 两表主键空间独立，必须按资产类型分组删除，避免误删
    const groups = groupRowsByAssetType(rows);
    const materialIds = groups.get("material")!.map((row) => row.id).filter((id): id is number => id != null);
    const qaIds = groups.get("qa")!.map((row) => row.id).filter((id): id is number => id != null);
    if (materialIds.length) await MaterialAPI.deleteMaterial(materialIds);
    if (qaIds.length) await QAPairAPI.delete(qaIds);
    faTableRef.value?.clearSelection();
    await refreshRemove();
  } finally {
    batchDeleting.value = false;
  }
}

const opCtx = {
  onDetail: (id: number) => void openMaterialDetail(id),
  onEdit: (id: number) => void handleOpenDialog("update", id),
  onDelete: (row: MaterialTable) => void deleteRow(row),
};
</script>

<style scoped>
.material-detail-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(250px, 30%);
  align-items: start;
  gap: 18px;
}

.material-detail-layout__main {
  min-width: 0;
}

.material-assets {
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}

.material-assets__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.material-assets__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.material-assets__tip {
  margin-bottom: 8px;
}

.material-assets__empty {
  padding: 12px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-lighter);
  border-radius: 8px;
}

.material-assets__list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.material-asset {
  position: relative;
  width: min(132px, 100%);
  margin: 0;
  padding: 6px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}

.material-asset__thumb {
  width: 120px;
  height: 92px;
  border-radius: 6px;
  overflow: hidden;
  background: var(--el-fill-color-lighter);
}

.material-asset__fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.material-asset__caption {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.material-asset__remove {
  padding-left: 0;
}

.ledger-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.ledger-toolbar__group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.ledger-format-hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  white-space: normal;
}

.parse-task-hint {
  font-size: 12px;
  color: var(--el-color-primary);
  white-space: nowrap;
}

.parse-task-hint.is-failed {
  color: var(--el-color-danger);
}

.base-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
  gap: 16px;
}

.base-list-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 12px;
}

.base-card {
  display: flex;
  flex-direction: column;
  min-height: 180px;
}

.base-card :deep(.el-card__body) {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.base-card__heading {
  display: flex;
  align-items: center;
  gap: 10px;
}

.base-card__heading > :deep(.el-checkbox) {
  flex: none;
  height: 32px;
  margin-right: 0;
}

.base-card__heading-main {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
  gap: 8px;
}

.base-card__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: auto;
  padding-top: 12px;
}

.base-card__actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.base-title {
  display: inline-flex;
  min-height: 32px;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--el-color-primary);
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
  overflow-wrap: anywhere;
}

.base-title__icon {
  flex: none;
  font-size: 18px;
}

.base-description {
  margin: 12px 0 0;
  color: var(--el-text-color-regular);
  white-space: pre-wrap;
  word-break: break-word;
}

.chunk-count-link {
  color: var(--el-color-primary);
  cursor: pointer;
  font-weight: 600;
}

.chunk-count-link:hover {
  text-decoration: underline;
}

.document-preview__columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 28%);
  align-items: start;
  gap: 20px;
}

.document-preview__main,
.document-preview__sidebar {
  min-width: 0;
}

.document-preview__sidebar {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}

.document-preview__sidebar .chunk-diagnostics {
  margin-bottom: 0;
}

.document-preview__filename,
.preview-images__list {
  overflow-wrap: anywhere;
}

.preview-images {
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.preview-images__title {
  margin: 0 0 8px;
  color: var(--el-text-color-primary);
  font-size: 14px;
  font-weight: 600;
}

.preview-images__list {
  max-height: min(220px, 30vh);
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.preview-images__list li {
  padding: 6px 8px 6px 0;
}

.preview-images__list li + li {
  border-top: 1px solid var(--el-border-color-lighter);
}

.preview-images__list small {
  color: var(--el-text-color-secondary);
}

@media (max-width: 960px) {
  .material-detail-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .document-preview__columns {
    grid-template-columns: minmax(0, 1fr);
  }
}

.preview-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 24px;
  padding: 12px 16px;
  margin-bottom: 16px;
  background: var(--el-fill-color-lighter);
  border-radius: 8px;
}

.summary-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.summary-label {
  color: var(--el-text-color-secondary);
}

.summary-value {
  color: var(--el-text-color-primary);
  font-weight: 600;
}

.chunk-diagnostics {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px;
  margin-bottom: 16px;
  background: var(--el-fill-color-lighter);
  border-radius: 8px;
}

.chunk-diagnostics__row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.chunk-diagnostics__label {
  flex: 0 0 72px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.chunk-diagnostics__values {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.chunk-diagnostics__value {
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-primary);
}

.chunk-diagnostics__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.chunk-diagnostics__empty {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.qa-answer-preview {
  color: var(--el-text-color-regular);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

:deep(.parse-status-indicator) {
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  width: 86px;
  height: 24px;
  gap: 6px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

:deep(.parse-status-indicator__icon) {
  display: block;
  flex: 0 0 14px;
  width: 14px;
  height: 14px;
  color: var(--el-color-primary);
}

:deep(.parse-status-indicator.is-parsing .parse-status-indicator__icon) {
  animation: parse-pending-spin 1s linear infinite;
}

@keyframes parse-pending-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  :deep(.parse-status-indicator.is-parsing .parse-status-indicator__icon) {
    animation-duration: 3s;
  }
}

.chunk-preview-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
}

.chunk-preview-cell .qa-answer-preview {
  width: 100%;
}

.chunk-detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  margin-bottom: 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.chunk-full-content {
  max-height: min(62vh, 560px);
  overflow: auto;
  margin: 0;
  padding: 14px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-primary);
  font: inherit;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
