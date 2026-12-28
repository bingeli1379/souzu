<script setup lang="ts">
import { useTemplateRef } from 'vue'
import type { Attachment } from '../api'
import {
  AttachmentImage,
  EDITOR_TOOLBAR,
  Embed,
  MARKDOWN_OPTIONS,
  withImageUpload,
} from '../editor'

// Where people write markdown: the same editor and toolbar everywhere (D230). Not to be put in
// a <form>: the toolbar's buttons would submit it.
const props = defineProps<{
  // What the text is, for a screen reader: said outright, or the id of the label above.
  label?: string
  labelledby?: string
  // The item or task images in the text belong to; left out while there is none yet.
  owner?: string
  attach?: (file: File) => Promise<Attachment | undefined>
  size: 'small' | 'medium' | 'large' | 'page'
  // Headings wear their number.
  numbered?: boolean
}>()
const text = defineModel<string>({ required: true })

// Built once: a new object on each render makes UEditor rebuild the editor and register its
// plugins twice ("Adding different instances of a keyed plugin").
const extensions =
  props.owner === undefined ? [Embed] : [Embed, AttachmentImage.configure({ itemRef: props.owner })]
const attributes: Record<string, string> =
  props.labelledby === undefined
    ? { 'aria-label': props.label ?? '' }
    : { 'aria-labelledby': props.labelledby }
const editorProps =
  props.attach === undefined ? { attributes } : withImageUpload({ attributes }, props.attach)
// On the editable element itself, not the wrapper: padding and height on the wrapper are blank
// space a click does not reach the editor through.
const HEIGHT = {
  small: '[&_.ProseMirror]:min-h-24',
  medium: '[&_.ProseMirror]:min-h-40',
  large: '[&_.ProseMirror]:min-h-[30vh]',
  page: '[&_.ProseMirror]:min-h-[60vh]',
}
const ui = {
  content: `markdown h-auto [&_.ProseMirror]:px-3 [&_.ProseMirror]:py-2 ${HEIGHT[props.size]} ${props.numbered ? 'numbered' : ''}`,
}

const inner = useTemplateRef('inner')
defineExpose({
  insertImage(attachment: Attachment): void {
    inner.value?.editor
      ?.chain()
      .focus()
      .setImage({ src: `attachment:${attachment.id}`, alt: attachment.filename })
      .run()
  },
})
</script>

<template>
  <UEditor
    ref="inner"
    v-slot="{ editor }"
    v-model="text"
    content-type="markdown"
    :markdown="MARKDOWN_OPTIONS"
    :image="false"
    :mention="false"
    :extensions="extensions"
    :editor-props="editorProps"
    class="rounded-md border border-default"
    :ui="ui"
  >
    <UEditorToolbar
      :editor="editor"
      :items="EDITOR_TOOLBAR"
      class="flex-wrap border-b border-default px-2 py-1"
    />
  </UEditor>
</template>
