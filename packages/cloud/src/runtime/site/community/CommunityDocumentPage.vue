<script setup lang="ts">
import { CLOUD_COMMUNITY_PATH, cloudCommunityPath, type CommunityDocument } from '#cloud/contract'

/**
 * A community file's page as the server draws it for crawlers that run no script: its preview,
 * how to open it, its license and the works it is made from, and its named versions. The app replaces it when it mounts.
 */
const { document, description } = defineProps<{
  document: CommunityDocument
  description: string
}>()
</script>

<template>
  <main>
    <h1>{{ document.name }}</h1>
    <p>{{ description }}</p>
    <img :src="document.thumbnailPath" :alt="document.name" />
    <p><a :href="cloudCommunityPath(document.id)">Open in OpenPencil</a></p>
    <p v-if="document.license">License: {{ document.license }}</p>
    <section v-if="document.credits.length > 0">
      <h2>Made from</h2>
      <ul>
        <li v-for="credit in document.credits" :key="credit.url">
          <a :href="credit.url">{{ credit.name }}</a> by {{ credit.author }}, {{ credit.license }}
        </li>
      </ul>
    </section>
    <section v-if="document.versions.length > 0">
      <h2>Versions</h2>
      <ul>
        <li v-for="version in document.versions" :key="version.id">
          <time :datetime="version.createdAt">{{ version.name }}</time>
          <p v-if="version.description">{{ version.description }}</p>
        </li>
      </ul>
    </section>
    <p><a :href="CLOUD_COMMUNITY_PATH">All community files</a></p>
  </main>
</template>
