import { ref } from 'vue'

// Whether the person signed in may change anything (D227). A viewer may not: the server turns
// their writes away, and what would only fail is not shown.
export const mayChange = ref(true)
