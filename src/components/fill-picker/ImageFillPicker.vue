<script setup lang="ts">
import { useFileDialog } from '@vueuse/core'
import { computed, ref, useTemplateRef } from 'vue'

import type { StockPhotoResult } from '@open-pencil/core/tools'
import type { Fill, ImageScaleMode } from '@open-pencil/scene-graph'
import { cropImageTransform } from '@open-pencil/scene-graph/images'
import { useMessages } from '@open-pencil/vue/i18n'
import type { ImageCropTarget } from '@open-pencil/vue/shared/input'

import { useEditorStore } from '@/app/editor/active-store'
import { downloadPhoto } from '@/app/editor/photos/download'
import type { PhotoService } from '@/app/editor/photos/search'
import { toast } from '@/app/shell/ui'
import NumberField from '@/components/inputs/NumberField.vue'
import PhotoPicker from '@/components/photo-picker/PhotoPicker.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { useImageDrop } from '@/components/ui/drop/useImageDrop'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import ImageAdjustments from './ImageAdjustments.vue'
import { useImageFill } from './useImageFill'

const {
  fill,
  layerSize = null,
  cropTarget = null,
  cropActive = false,
  cropAspectRatio = 'free',
  cropZoom = null
} = defineProps<{
  fill: Fill
  /** The layer the fill is on, which a new crop starts by covering, as Fill does. */
  layerSize?: { width: number; height: number } | null
  /** The one editable paint this picker can crop. */
  cropTarget?: ImageCropTarget | null
  /** Whether that exact paint is the active image crop. */
  cropActive?: boolean
  /** The ratio last given to the layer, which its canvas handles keep. */
  cropAspectRatio?: number | 'original' | 'free'
  cropZoom?: number | null
}>()
const emit = defineEmits<{
  update: [fill: Fill]
  /**
   * A chosen, dropped, or downloaded image, which arrives once it is read: the fill with it, built
   * from the fill as it is when the image is applied.
   */
  image: [withImage: () => Fill]
  crop: []
  cropEnd: []
  'update:cropAspectRatio': [aspectRatio: number | 'original' | 'free']
  'update:cropZoom': [zoom: number]
  cropFit: []
  cropRotate: []
}>()

const store = useEditorStore()
const panels = useMessages('panels')
const pickerMessages = useMessages('panels/pickers')
const scaleModes = computed<{ value: ImageScaleMode; label: string }[]>(() => [
  { value: 'FILL', label: pickerMessages.value.imageFill },
  { value: 'FIT', label: pickerMessages.value.imageFit },
  { value: 'CROP', label: pickerMessages.value.imageCrop },
  { value: 'TILE', label: pickerMessages.value.imageTile }
])

const { url: imagePreviewURL, size: imageSize } = useImageFill(() => fill.imageHash, {
  measure: true
})

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']

const { open: pickImage, onChange: onFileChange } = useFileDialog({
  accept: IMAGE_TYPES.join(','),
  multiple: false
})

function fillWith(bytes: Uint8Array) {
  const hash = store.storeImage(bytes)
  emit('image', () => ({
    ...fill,
    type: 'IMAGE',
    imageHash: hash,
    imageScaleMode: fill.imageScaleMode ?? 'FILL'
  }))
}

async function fillWithFile(file: File) {
  fillWith(new Uint8Array(await file.arrayBuffer()))
}

onFileChange((files) => {
  const file = files?.[0]
  if (file) void fillWithFile(file)
})

// An image dropped on the well fills as one chosen with the button does; with several, the first.
const well = useTemplateRef<HTMLElement>('well')
const { dragging } = useImageDrop(well, {
  accepts: (file) => IMAGE_TYPES.includes(file.type),
  onImages: ([file]) => {
    if (file) void fillWithFile(file)
  }
})

async function fillWithPhoto(photo: StockPhotoResult, service: PhotoService) {
  try {
    fillWith((await downloadPhoto(service, photo)).bytes)
  } catch {
    toast.error(pickerMessages.value.insertPhotoFailed)
  }
}

/**
 * Figma keeps a crop through other modes, which ignore it, but a new crop starts over from where
 * the image is; without the layer's or image's size the renderer frames it as Fill does.
 */
function cropStart(): Fill['imageTransform'] {
  const image = imageSize.value
  if (!layerSize || !image) return undefined
  return cropImageTransform(fill, layerSize, image.width, image.height)
}

const scaleMode = computed({
  // A crop started on the canvas writes its mode with its first change.
  get: (): ImageScaleMode => (cropActive ? 'CROP' : (fill.imageScaleMode ?? 'FILL')),
  set: (mode: ImageScaleMode) => {
    if (mode === scaleMode.value) return
    // A crop that has changed nothing yet left the paint in this mode.
    if (mode === (fill.imageScaleMode ?? 'FILL')) {
      emit('cropEnd')
      return
    }
    const next: Fill = { ...fill, imageScaleMode: mode }
    if (mode === 'CROP') next.imageTransform = cropStart()
    emit('update', next)
    if (mode === 'CROP') emit('crop')
    else emit('cropEnd')
  }
})

/** A tile's size as a percentage of the image's own. */
const tileScale = computed(() => Math.round((fill.scale && fill.scale > 0 ? fill.scale : 1) * 100))
function setTileScale(percent: number) {
  if (percent > 0) emit('update', { ...fill, scale: percent / 100 })
}

function rotate() {
  emit('update', { ...fill, imageRotation: ((fill.imageRotation ?? 0) + 90) % 360 })
}

const cropAspectRatios = computed<{ value: number | 'original' | 'free'; label: string }[]>(() => [
  { value: 'original', label: pickerMessages.value.cropAspectOriginal },
  { value: 'free', label: pickerMessages.value.cropAspectFree },
  { value: 1, label: '1:1' },
  { value: 4 / 3, label: '4:3' },
  { value: 3 / 2, label: '3:2' },
  { value: 16 / 9, label: '16:9' },
  { value: 9 / 16, label: '9:16' }
])

/** The crop is open on the canvas, so its settings show in place of the button that opens it. */
const cropEditable = computed(() => cropActive && cropTarget !== null && cropZoom !== null)
const cropZoomEditing = ref(false)

function setCropZoom(zoom: number) {
  if (!cropZoomEditing.value && (cropZoom === null || Math.abs(cropZoom - zoom) > 1e-6))
    emit('update:cropZoom', zoom)
}

function commitCropZoom(zoom: number) {
  if (cropZoom === null || Math.abs(cropZoom - zoom) > 1e-6) emit('update:cropZoom', zoom)
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex items-center gap-1.5">
      <AppSelect
        data-test-id="fill-picker-image-scale-mode"
        :ui="{ trigger: 'w-28' }"
        :model-value="scaleMode"
        :options="scaleModes"
        @update:model-value="(m) => (scaleMode = m as ImageScaleMode)"
      />
      <div v-if="scaleMode === 'TILE'" class="w-16 flex-none">
        <NumberField
          :model-value="tileScale"
          :min="1"
          suffix="%"
          :aria-label="panels.imageTileScale"
          data-test-id="fill-picker-tile-scale"
          @update:model-value="setTileScale"
          @commit="setTileScale"
        />
      </div>
      <!-- A crop holds its own turn in its transform, so it turns the picture, not the image. -->
      <IconButton
        v-if="cropEditable"
        class="ms-auto"
        :label="pickerMessages.cropRotate"
        data-test-id="fill-picker-crop-rotate"
        @click="emit('cropRotate')"
      >
        <icon-lucide-rotate-cw class="size-3.5" />
      </IconButton>
      <IconButton
        v-else-if="scaleMode !== 'CROP'"
        class="ms-auto"
        :label="panels.rotate90"
        data-test-id="fill-picker-rotate-image"
        @click="rotate"
      >
        <icon-lucide-rotate-cw class="size-3.5" />
      </IconButton>
      <AppButton
        v-else-if="cropTarget"
        size="xs"
        variant="outline"
        class="ms-auto shrink-0"
        data-test-id="fill-picker-crop-image"
        @click="emit('crop')"
      >
        {{ pickerMessages.cropImage }}
      </AppButton>
    </div>
    <div v-if="cropEditable" class="space-y-2" data-test-id="fill-picker-crop-controls">
      <div class="flex items-center gap-1.5">
        <NumberField
          class="w-16 flex-none"
          :model-value="Math.round(cropZoom ?? 100)"
          :min="1"
          :max="10000"
          suffix="%"
          :inherit-binding="false"
          :aria-label="pickerMessages.cropZoom"
          data-test-id="fill-picker-crop-zoom"
          @update:model-value="setCropZoom"
          @editing-change="cropZoomEditing = $event"
          @commit="commitCropZoom"
        />
        <AppSelect
          class="min-w-0 flex-1"
          :label="pickerMessages.cropAspectRatio"
          :model-value="cropAspectRatio"
          :options="cropAspectRatios"
          data-test-id="fill-picker-crop-aspect-ratio"
          @update:model-value="
            emit('update:cropAspectRatio', $event as number | 'original' | 'free')
          "
        />
      </div>
      <AppButton
        size="sm"
        variant="outline"
        class="w-full"
        data-test-id="fill-picker-crop-fit"
        @click="emit('cropFit')"
      >
        {{ pickerMessages.cropResizeToFit }}
      </AppButton>
    </div>
    <!--
      As Figma's image fill: its framing above, then the image, with its actions in the middle. With no image they show at
      once; over an image they show on hover or when the keyboard reaches them.
    -->
    <div
      ref="well"
      class="group relative flex aspect-square items-center justify-center overflow-hidden rounded border border-border bg-panel-secondary data-[dragging]:border-accent"
      :data-empty="imagePreviewURL ? undefined : ''"
      :data-dragging="dragging ? '' : undefined"
      data-test-id="fill-picker-image-well"
    >
      <img
        v-if="imagePreviewURL"
        :src="imagePreviewURL"
        alt=""
        class="max-h-full max-w-full object-contain"
      />
      <div
        class="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/45 opacity-0 transition-opacity group-hover:opacity-100 group-data-[empty]:bg-transparent group-data-[empty]:opacity-100 has-[:focus-visible]:opacity-100 motion-reduce:transition-none"
      >
        <AppButton
          size="sm"
          variant="outline"
          class="w-32 bg-panel"
          data-test-id="fill-picker-choose-image"
          @click="pickImage()"
        >
          <template #leading><icon-lucide-upload class="size-3" /></template>
          {{ fill.imageHash ? pickerMessages.replaceImage : pickerMessages.chooseImage }}
        </AppButton>
        <PhotoPicker :heading="pickerMessages.stockPhoto" @select="fillWithPhoto">
          <template #trigger>
            <AppButton
              size="sm"
              variant="outline"
              class="w-32 bg-panel"
              data-test-id="fill-picker-stock-photo"
            >
              <template #leading><icon-lucide-image-plus class="size-3" /></template>
              {{ pickerMessages.stockPhoto }}
            </AppButton>
          </template>
        </PhotoPicker>
      </div>
    </div>
    <ImageAdjustments :fill @update="emit('update', $event)" />
  </div>
</template>
