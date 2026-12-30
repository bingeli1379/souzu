/// <reference types="vitepress/client" />

import { useData, withBase } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import './style.css'

// The home page's `picture`, between its title and its features: markdown there only comes last.
const HomePicture = () => {
  const { picture } = useData().frontmatter.value as { picture?: { src: string; alt: string } }
  if (picture === undefined) return null
  const src = withBase(picture.src)
  return h('div', { class: 'home-picture' }, [
    h('a', { href: src, target: '_blank' }, [h('img', { src, alt: picture.alt })]),
  ])
}

export default {
  extends: DefaultTheme,
  Layout: () => h(DefaultTheme.Layout, null, { 'home-features-before': () => h(HomePicture) }),
}
