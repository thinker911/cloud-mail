<template>
  <div class="box">
    <div class="header-actions">
      <Icon class="icon" icon="material-symbols-light:arrow-back-ios-new" width="20" height="20" @click="handleBack"/>
      <Icon v-perm="'email:delete'" class="icon" icon="uiw:delete" width="16" height="16" @click="handleDelete"/>
      <Icon v-if="email.content || email.text" class="icon translate-btn"
            :class="{ 'translate-on': showTranslation, 'translate-loading': translateLoading }"
            icon="material-symbols:translate" width="20" height="20"
            @click="toggleTranslate"/>
      <Icon v-if="canMarkOtherRead" class="icon read-by-admin-btn"
            icon="material-symbols:mark-email-read" width="20" height="20"
            :title="t('markOtherRead')" @click="markOtherRead"/>
      <span class="star" v-if="emailStore.contentData.showStar">
        <Icon class="icon" @click="changeStar" v-if="email.isStar" icon="fluent-color:star-16" width="20" height="20"/>
        <Icon class="icon" @click="changeStar" v-else icon="solar:star-line-duotone" width="18.5" height="18.5"/>
      </span>
      <Icon class="icon" v-if="email.emailId && (emailStore.contentData.showReply || isAllMailView)" @click="openReply" icon="fluent-mdl2:reply" width="19" height="19" :title="t('reply')" />
      <Icon class="icon" v-if="email.emailId && (emailStore.contentData.showReply || isAllMailView)" @click="openForward" icon="iconoir:arrow-up-right" width="20" height="20" />
    </div>
    <div></div>
    <el-scrollbar class="scrollbar">
      <div class="container">
        <div class="email-title">
          {{ email.subject }}
        </div>
        <div class="content">
          <div class="email-info">
            <div class="address-meta">
              <div class="send"><span class="send-source">{{$t('from')}}</span>
                <div class="send-name" ref="sendNameRef" :class="{ 'is-wrapped': senderWrapped }">
                  <span class="send-name-title">{{ email.name }}</span>
                  <span class="send-email"><{{ email.sendEmail }}></span>
                  <span class="sent-via" v-if="sentViaEmail">
                    <el-tooltip effect="dark" :content="$t('sentVia', { email: sentViaEmail })">
                      <span>
                        <el-tag size="small" disable-transitions>{{ $t('sentViaTag') }}</el-tag>
                      </span>
                    </el-tooltip>
                  </span>
                </div>
              </div>
              <div class="receive"><span class="source">{{$t('recipient')}}</span><span class="receive-email">{{  formateReceive(email.recipient) }}</span></div>
              <div class="receive" v-if="ccText"><span class="source">{{$t('cc')}}</span><span class="receive-email">{{ ccText }}</span></div>
              <div class="date">
                <div>{{ formatDetailDate(email.createTime) }}</div>
              </div>
            </div>
            <el-alert v-if="email.status === 3" :closable="false" :title="toMessage(email.message)" class="email-msg" type="error" show-icon />
            <el-alert v-if="email.status === 4" :closable="false" :title="$t('complained')" class="email-msg" type="warning" show-icon />
            <el-alert v-if="email.status === 5" :closable="false" :title="$t('delayed')" class="email-msg" type="warning" show-icon />
          </div>
          <el-scrollbar class="htm-scrollbar" :class="!email.attList?.length ? 'bottom-distance' : ''">
            <pre v-if="translateLoading" class="email-text translated-text translate-pending">{{ t('translating') }}</pre>
            <div v-else-if="showTranslation" class="email-text translated-text" v-html="translatedHtml"></div>
            <ShadowHtml v-else-if="email.content" class="shadow-html" :html="formatImage(email.content)" />
            <pre v-else class="email-text" >{{email.text}}</pre>
          </el-scrollbar>
          <div class="att" v-if="email.attList?.length > 0">
            <div class="att-title">
              <span>{{$t('attachments')}}</span>
              <span>{{$t('attCount',{total: email.attList.length})}}</span>
            </div>
            <div class="att-box">

              <div class="att-item" v-for="att in email.attList" :key="att.attId">
                <div class="att-icon" @click="showImage(att.key)">
                  <Icon v-bind="getIconByName(att.filename)" />
                </div>
                <div class="att-name" @click="showImage(att.key)">
                  {{ att.filename }}
                </div>
                <div class="att-size">{{ formatBytes(att.size) }}</div>
                <div class="opt-icon att-icon">
                  <Icon v-if="isImage(att.filename)" icon="hugeicons:view" width="22" height="22" @click="showImage(att.key)"/>
                  <a :href="cvtR2Url(att.key)" download>
                    <Icon icon="system-uicons:push-down" width="22" height="22"/>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </el-scrollbar>
    <el-image-viewer
        v-if="showPreview"
        :url-list="srcList"
        show-progress
        @close="showPreview = false"
    />
  </div>
</template>
<script setup>
import ShadowHtml from '@/components/shadow-html/index.vue'
import {computed, reactive, ref, watch, onMounted, onUnmounted, nextTick} from "vue";
import {useRouter, useRoute} from 'vue-router'
import {ElMessage, ElMessageBox} from 'element-plus'
import {emailDelete, emailRead, emailReadByAdmin, emailTranslate} from "@/request/email.js";
import {Icon} from "@iconify/vue";
import {useEmailStore} from "@/store/email.js";
import {useUserStore} from "@/store/user.js";
import {hasPerm} from "@/perm/perm.js";
import {useAccountStore} from "@/store/account.js";
import {formatDetailDate} from "@/utils/day.js";
import {starAdd, starCancel} from "@/request/star.js";
import {getExtName, formatBytes} from "@/utils/file-utils.js";
import {cvtR2Url,toOssDomain} from "@/utils/convert.js";
import {getIconByName} from "@/utils/icon-utils.js";
import {useSettingStore} from "@/store/setting.js";
import {allEmailDelete} from "@/request/all-email.js";
import {useUiStore} from "@/store/ui.js";
import {useI18n} from "vue-i18n";
import {EmailUnreadEnum} from "@/enums/email-enum.js";
const { t } = useI18n()

const uiStore = useUiStore();
const settingStore = useSettingStore();
const accountStore = useAccountStore();
const emailStore = useEmailStore();
const router = useRouter()
const route = useRoute()
// 管理员在「全部邮件」里看别人甚至无主邮件时，也允许直接回信
const isAllMailView = computed(() => route.params.mailbox === 'all-mail')
const sendNameRef = ref(null)
const senderWrapped = ref(false)
let senderResizeObserver = null

const showPreview = ref(false)
const srcList = reactive([])


// 邮件翻译
const translateLoading = ref(false)
const showTranslation = ref(false)
const translatedMap = reactive({})
const translatedQueue = []
const translatedText = computed(() => translatedMap[email.value?.emailId] || '')

function plainEmailText() {
  const current = email.value
  const html = current?.content || ''
  if (html) {
    const box = document.createElement('div')
    box.innerHTML = html
    box.querySelectorAll('a[href]').forEach(link => {
      const href = link.getAttribute('href') || ''
      if (!/^https?:\/\//i.test(href)) {
        return
      }
      const label = (link.textContent || '').replace(/\s+/g, ' ').trim() || href
      link.replaceWith(`[${label}](${href})`)
    })
    box.querySelectorAll('img, style, script').forEach(node => node.remove())
    box.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, tr, blockquote, br').forEach(node => {
      node.append('\n')
    })
    return (box.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
  }
  return String(current?.text || '')
}

function escapeHtml(value) {
  return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
}

function renderTranslated(text) {
  if (!text) {
    return ''
  }
  const links = []
  const hold = (html) => `\u0000${links.push(html) - 1}\u0000`
  let out = escapeHtml(text)
  out = out.replace(/\*\*([^*]+)\*\*/g, '$1')
  out = out.replace(/`([^`]+)`/g, '$1')
  out = out.replace(/^#{1,6}\s+/gm, '')
  out = out.replace(/^[-*]\s+/gm, '· ')
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s()]+)\)/g, (m, label, url) =>
      hold(`<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`))
  out = out.replace(/https?:\/\/[^\s<>"')\]]+/g, url =>
      hold(`<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`))
  out = out.replace(/\u0000(\d+)\u0000/g, (m, i) => links[Number(i)] || '')
  return out
}

const translatedHtml = computed(() => renderTranslated(translatedText.value))

// 管理员在详情页手动把他人邮件标为已读（普通读信流程刻意不动别人的未读）
const userStore = useUserStore()
const canMarkOtherRead = computed(() => {
  const current = email.value
  if (!current?.emailId || current.unread !== EmailUnreadEnum.UNREAD) return false
  if (!hasPerm('all-email:query')) return false
  const mineId = userStore.user?.userId != null ? String(userStore.user.userId) : null
  const ownerId = current.userId != null ? String(current.userId) : null
  // 自己的邮件由读信流程自动标已读；他人的、无主邮件（userId 为 0/null）都提供手动按钮
  if (mineId && ownerId && ownerId === mineId) return false
  return true
})

function markOtherRead() {
  const current = email.value
  if (!current?.emailId) return
  const emailId = current.emailId
  ElMessageBox.confirm(t('markOtherReadConfirm'), t('markOtherRead'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => emailReadByAdmin([emailId])).then(() => {
    current.unread = EmailUnreadEnum.READ
    if (emailStore.detailMap[emailId]) {
      emailStore.detailMap[emailId].unread = EmailUnreadEnum.READ
    }
    emailStore.markListRead(emailId)
    ElMessage({message: t('markOtherReadDone'), type: 'success', plain: true})
  }).catch(() => {})
}

async function toggleTranslate() {
  const emailId = email.value?.emailId
  if (!emailId) return

  if (translatedMap[emailId]) {
    showTranslation.value = !showTranslation.value
    return
  }

  const text = plainEmailText()
  if (!text.trim()) {
    ElMessage({message: t('noContentToTranslate'), type: 'warning', plain: true})
    return
  }

  translateLoading.value = true
  try {
    const data = await emailTranslate(text)
    const result = data?.translation || data?.data?.translation || ''
    if (result) {
      translatedMap[emailId] = result
      translatedQueue.push(emailId)
      while (translatedQueue.length > 20) {
        delete translatedMap[translatedQueue.shift()]
      }
      showTranslation.value = true
    }
  } catch (e) {
    console.error(e)
  } finally {
    translateLoading.value = false
  }
}

watch(() => emailStore.contentData.email?.emailId, () => {
  showTranslation.value = false
})

const email = computed(() => emailStore.contentData.email || {
  emailId: 0,
  attList: [],
  content: '',
  text: '',
  recipient: '[]',
})

const ccText = computed(() => formateReceive(email.value.cc))

const sentViaEmail = computed(() => {
  const raw = String(email.value.senderEmail || '').trim()
  if (!raw) return ''
  const matched = raw.match(/<([^>]+)>/)
  const address = (matched ? matched[1] : raw).trim()
  if (!address || address.toLowerCase() === String(email.value.sendEmail || '').trim().toLowerCase()) return ''
  return address
})

watch(() => accountStore.currentAccountId, () => {
  handleBack()
})

let readRequesting = false

function contentWidth(el) {
  const range = document.createRange()
  range.selectNodeContents(el)
  const width = range.getBoundingClientRect().width
  range.detach()
  return width
}

function updateSenderWrap() {
  const root = sendNameRef.value
  if (!root) return
  const name = root.querySelector('.send-name-title')
  const mail = root.querySelector('.send-email')
  const tag = root.querySelector('.sent-via')
  if (!name || !mail) {
    senderWrapped.value = false
    return
  }
  const gap = 6
  let need = contentWidth(name) + gap + contentWidth(mail)
  if (tag) need += gap + contentWidth(tag)
  senderWrapped.value = need > root.clientWidth + 0.5
}


function tryMarkRead() {
  if (!emailStore.contentData.showUnread || readRequesting) return
  const current = email.value
  if (!current?.emailId || current.unread !== EmailUnreadEnum.UNREAD) return

  // 等详情数据就绪（detailMap 已写入，或正文已有内容）再标已读
  const full = emailStore.detailMap[current.emailId]
  const detailReady = !!full || !!(current.content || current.text)
  if (!detailReady) return

  readRequesting = true
  const emailId = current.emailId
  current.unread = EmailUnreadEnum.READ
  if (emailStore.detailMap[emailId]) {
    emailStore.detailMap[emailId].unread = EmailUnreadEnum.READ
  }
  emailStore.markListRead(emailId)
  emailRead([emailId]).finally(() => {
    readRequesting = false
  })
}

watch(
  () => [
    email.value?.emailId,
    email.value?.content,
    email.value?.text,
    emailStore.detailMap[email.value?.emailId]
  ],
  () => tryMarkRead(),
  { flush: 'post' }
)

watch(
  () => [email.value?.name, email.value?.sendEmail, sentViaEmail.value],
  () => nextTick(updateSenderWrap)
)

onMounted(() => {
  tryMarkRead()
  if (!userStore.user?.userId) userStore.refreshUserInfo()
  window.addEventListener('keydown', handleKeyDown);
  senderResizeObserver = new ResizeObserver(() => updateSenderWrap())
  if (sendNameRef.value) senderResizeObserver.observe(sendNameRef.value)
  nextTick(updateSenderWrap)
})

onUnmounted(() => {
  emailStore.contentData.showUnread = false;
  readRequesting = false
  window.removeEventListener('keydown', handleKeyDown);
  senderResizeObserver?.disconnect()
})

function handleKeyDown(event) {
  if (event.key !== 'Escape') return;
  if (showPreview.value) return;
  if (document.querySelector('.el-message-box')) return;
  const writeBox = document.querySelector('.write-box');
  if (writeBox && writeBox.offsetParent !== null) return;
  handleBack();
}

// 回复/转发前置校验：没有发件权限、额度用完都在点开写信框之前提示
async function guardSend() {
  try {
    await userStore.refreshUserInfo()
  } catch (e) {
    // 拉取失败就沿用缓存，交给后端兜底
  }

  if (!hasPerm('email:send')) {
    ElMessage({message: t('noSendPerm'), type: 'warning', plain: true})
    return false
  }

  const role = userStore.user?.role || {}
  const used = Number(userStore.user?.sendCount || 0)
  const limit = Number(role.sendCount || 0)

  if (role.sendType === 'ban') {
    ElMessage({message: t('sendBanned'), type: 'warning', plain: true})
    return false
  }

  // 收件人是站内邮箱时不占发件额度，只要角色有发件权限就能发
  const target = String(email.value?.sendEmail || '')
  const targetDomain = target.includes('@') ? '@' + target.split('@').pop().toLowerCase() : ''
  const internalTarget = Boolean(targetDomain) && (settingStore.domainList || []).some(item => String(item).toLowerCase() === targetDomain)

  if (!internalTarget && limit > 0 && used >= limit) {
    ElMessage({
      message: role.sendType === 'day' ? t('daySendLimitReached') : t('totalSendLimitReached'),
      type: 'warning',
      plain: true
    })
    return false
  }

  return true
}

async function openReply() {
  if (!(await guardSend())) return
  uiStore.writerRef.openReply(email.value)
}

async function openForward() {
  if (!(await guardSend())) return
  uiStore.writerRef.openForward(email.value)
}

function toMessage(message) {
  return  message ? JSON.parse(message).message : '';
}

function formatImage(content) {
  content = content || '';
  const domain = settingStore.settings.r2Domain;
  return content.replace(/{{domain}}/g, toOssDomain(domain) + '/');
}

function showImage(key) {
  if (!isImage(key)) return;
  const url = cvtR2Url(key)
  srcList.length = 0
  srcList.push(url)
  showPreview.value = true
}

function isImage(filename) {
  return ['png', 'jpg', 'jpeg', 'bmp', 'gif','jfif'].includes(getExtName(filename))
}

function formateReceive(recipient) {
  if (!recipient) return ''
  recipient = JSON.parse(recipient)
  return recipient.map(item => item.address).join(', ')
}

function changeStar() {
  if (email.value.isStar) {
    email.value.isStar = 0;
    starCancel(email.value.emailId).then(() => {
      email.value.isStar = 0;
      emailStore.cancelStarEmailId = email.value.emailId
      setTimeout(() => emailStore.cancelStarEmailId = 0)
      emailStore.starScroll?.deleteEmail([email.value.emailId])
    }).catch((e) => {
      console.error(e)
      email.value.isStar = 1;
    })
  } else {
    email.value.isStar = 1;
    starAdd(email.value.emailId).then(() => {
      email.value.isStar = 1;
      emailStore.addStarEmailId = email.value.emailId
      setTimeout(() => emailStore.addStarEmailId = 0)
      emailStore.starScroll?.addItem(email.value)
    }).catch((e) => {
      console.error(e)
      email.value.isStar = 0;
    })
  }
}

const handleBack = () => {
  router.back()
}

const handleDelete = () => {
  ElMessageBox.confirm(t('delEmailConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    if (emailStore.contentData.delType === 'logic') {
      emailDelete(email.value.emailId).then(() => {
        ElMessage({
          message: t('delSuccessMsg'),
          type: 'success',
          plain: true,
        })
        emailStore.deleteIds = [email.value.emailId]
      })
    } else  {

      allEmailDelete(email.value.emailId).then(() => {
        ElMessage({
          message: t('delSuccessMsg'),
          type: 'success',
          plain: true,
        })
        emailStore.deleteIds = [email.value.emailId]
      })
    }

    router.back()
  })
}
</script>
<style scoped lang="scss">
.read-by-admin-btn {
  transition: color 200ms;

  &:hover {
    color: var(--el-color-primary);
  }
}

.translate-btn {
  transition: color 200ms;

  &.translate-on {
    color: var(--el-color-primary);
  }

  &.translate-loading {
    animation: translate-spin 1s linear infinite;
  }
}

@keyframes translate-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.translate-pending {
  color: var(--el-text-color-secondary);
}

.translated-text {
  white-space: pre-wrap;
  display: block;

  :deep(a) {
    color: var(--el-color-primary);
    text-decoration: underline;
    word-break: break-all;
  }

  word-break: break-word;
  font-family: inherit;
  line-height: 1.8;
}

.box {
  height: 100%;
  overflow: hidden;
}

.header-actions {
  padding: 9px 15px 9px;
  display: flex;
  align-items: center;
  gap: 20px;
  box-shadow: var(--header-actions-border);
  font-size: 18px;
  .star {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 21px;
  }
  .icon {
    cursor: pointer;
  }
}


.scrollbar {
  height: calc(100% - 38px);
  width: 100%;
}

.container {
  font-size: 14px;
  padding-left: 20px;
  padding-right: 20px;
  padding-top: 10px;
  @media (max-width: 1023px) {
    padding-left: 15px;
    padding-right: 15px;
  }

  .email-title {
    font-size: 20px;
    font-weight: bold;
    margin-bottom: 10px;
  }

  .htm-scrollbar {
  }

  .content {
    display: flex;
    flex-direction: column;

    .att {
      margin-top: 30px;
      margin-bottom: 30px;
      border: 1px solid var(--light-border-color);
      padding: 14px;
      border-radius: 6px;
      width: fit-content;
      .att-box {
        min-width: min(410px,calc(100vw - 60px));
        max-width: 600px;
        display: grid;
        gap: 12px;
        grid-template-rows: 1fr;
      }

      .att-title {
        margin-bottom: 8px;
        display: flex;
        justify-content: space-between;
        span:first-child {
          font-weight: bold;
        }
      }

      .att-item {
        cursor: pointer;
        div {
          align-self: center;
        }
        background: var(--light-ill);
        padding: 5px 7px;
        border-radius: 4px;
        align-self: start;
        display: grid;
        grid-template-columns: auto 1fr auto auto;
        .att-icon {
          display: grid;
        }

        .att-size {
          color: var(--secondary-text-color);
        }

        .att-name {
          margin-left: 8px;
          margin-right: 8px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          word-break: break-all;
        }

        .att-image {
          width: 60px;
          height: 60px;
          object-fit: contain;
        }

        .opt-icon {
          padding-left: 10px;
          color: var(--secondary-text-color);
          align-items: center;
          display: flex;
          gap: 8px;
          cursor: pointer;
          a {
            color: var(--secondary-text-color);
            align-items: center;
            display: flex;
          }
        }
      }
    }

    .email-info {

      border-bottom: 1px solid var(--light-border-color);
      margin-bottom: 20px;
      padding-bottom: 8px;
      @media (max-width: 1024px) {
        margin-bottom: 15px;
      }
      .date {
        color: var(--regular-text-color);
        margin-bottom: 6px;
      }

      .email-msg {
        max-width: 400px;
        width: fit-content;
        margin-bottom: 15px;
      }

      .address-meta {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        column-gap: 10px;
        row-gap: 6px;
        align-items: baseline;
      }

      .send,
      .receive {
        display: contents;
      }

      .send {
        .send-name {
          color: var(--regular-text-color);
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          column-gap: 6px;

          .send-email {
            max-width: 100%;
            overflow-wrap: anywhere;
          }

          &.is-wrapped {
            .send-name-title {
              order: 1;
            }

            .sent-via {
              order: 2;
            }

            .send-email {
              order: 3;
              flex-basis: 100%;
            }
          }
        }
      }

      .receive {
        .receive-email {
          max-width: 700px;
          word-break: break-word;
        }
        span:nth-child(2) {
          color: var(--regular-text-color);
        }
      }

      .date {
        grid-column: 1 / -1;
      }

      .send-source,
      .source {
        white-space: nowrap;
        font-weight: bold;
        text-align: left;
      }
    }
  }
}

.shadow-html::after  {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: var(--message-block-color); /* 半透明黑色蒙层 */
  pointer-events: none; /* 不影响点击 */
}

.email-text {
  font-family: inherit;
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
}

.bottom-distance {
  margin-bottom: 30px;
}


</style>
