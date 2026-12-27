import { createApp } from 'vue'
import { startAppearanceSync } from 'simlab-ui/appearance'
import 'simlab-ui/tokens.css'
import 'simlab-ui/components.css'
import './style.css'
import App from './App.vue'
import { locale } from './bridge'

const appearance = startAppearanceSync({
  readAppearance: () => window.go.suitehost.Appearance.ReadAppearance()
}, {
  onLocale: value => { locale.value = value },
  onError: error => {
    if (error) {
      locale.value = 'zh-CN'
      console.warn('FECbus appearance', error)
    }
  }
})
if (import.meta.hot) import.meta.hot.dispose(appearance.dispose)

createApp(App).mount('#app')
