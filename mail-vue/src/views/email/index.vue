<template>
  <emailScroll ref="scroll"
               :cancel-success="cancelStar"
               :star-success="addStar"
               :getEmailList="getEmailList"
               :emailDelete="emailDelete"
               :star-add="starAdd"
               :star-cancel="starCancel"
               :email-read="markReadSelected"
               :email-read-all="readAll"
               :show-unread="true"
               :highlight-text="emailStore.searchParams.text"
               actionLeft="4px"
               @jump="jumpContent"
               @refresh-success="onRefreshSuccess"
  >
  </emailScroll>
</template>

<script setup>
import {useAccountStore} from "@/store/account.js";
import {useEmailStore} from "@/store/email.js";
import {useSettingStore} from "@/store/setting.js";
import emailScroll from "@/components/email-scroll/index.vue"
import {emailList, emailDelete, emailLatest, emailRead, emailReadAll, emailReadByAdmin} from "@/request/email.js";
import {starAdd, starCancel} from "@/request/star.js";
import {hasPerm} from "@/perm/perm.js";
import {useUserStore} from "@/store/user.js";
import {ElMessage, ElMessageBox} from "element-plus";
import {useI18n} from "vue-i18n";
import {defineOptions, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {sleep} from "@/utils/time-utils.js";
import router from "@/router/index.js";
import {
  inboxWs,
  isAutoRefreshEnabled,
} from "@/websocket/client.js";

defineOptions({
  name: 'email'
})

const {t} = useI18n();
const userStore = useUserStore();
const emailStore = useEmailStore();
const accountStore = useAccountStore();
const settingStore = useSettingStore();
const scroll = ref({})
const existIds = new Set();
let pullTimer = null

onMounted(() => {
  emailStore.emailScroll = scroll;
  // 收件箱实时：推送或重连后再拉 emailLatest，不按间隔轮询
  inboxWs.start({
    isEnabled: () => isAutoRefreshEnabled(settingStore.settings.autoRefresh),
    onMessage: onWsMessage,
    onReconnect: () => schedulePullLatest(),
  });
})

onBeforeUnmount(() => {
  if (pullTimer) {
    window.clearTimeout(pullTimer)
    pullTimer = null
  }
  inboxWs.stop()
})

watch(() => accountStore.currentAccountId, () => {
  scroll.value.refreshList();
})

watch(
  () => emailStore.searchParams,
  () => {
    scroll.value.refreshList()
  },
  {deep: true}
)

watch(() => settingStore.settings.autoRefresh, () => {
  inboxWs.sync()
})

function onRefreshSuccess() {
  inboxWs.retryNow()
}

// 全选后一键已读：直接作用于当前账号（或全部邮箱）下的所有未读收件
// 管理员在收件箱页看全站邮件
function listScope() {
  return hasPerm('all-email:query') ? 'all' : undefined
}

// 判断这条是否不属于当前登录账号（他人账号或无主邮件）
function isOthersEmail(item) {
  const mine = userStore.user?.userId
  const owner = item?.userId
  if (mine == null || owner == null) return true
  const ownerId = String(owner)
  return ownerId === '0' || ownerId !== String(mine)
}

// 收件箱（含管理员全站视图）标已读：碰到别人的邮件要先确认，并走管理员接口才会落库
function markReadSelected(emailIds) {
  if (!emailIds?.length) return
  const list = scroll.value?.emailList || []
  const hasOthers = emailIds.some(id =>
      isOthersEmail(list.find(item => String(item.emailId) === String(id))))

  if (!hasOthers) {
    emailRead(emailIds)
    return
  }

  ElMessageBox.confirm(t('markOthersReadConfirm'), t('markAsRead'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => emailReadByAdmin(emailIds)).then(() => {
    ElMessage({message: t('markReadSuccess'), type: 'success', plain: true})
    scroll.value?.refreshList()
  }).catch(() => {
    // 取消或失败都把列表拉回，撤掉本地先改的已读样式
    scroll.value?.refreshList()
  })
}

function readAll() {
  const current = accountStore.currentAccount;
  const scope = listScope();
  const run = () => emailReadAll(current?.accountId, current?.allReceive, 0, scope).then(() => {
    scroll.value.refreshList();
  });

  // 管理员全站视图下全选标已读会改到所有人，先确认
  if (scope !== 'all') {
    run();
    return;
  }

  ElMessageBox.confirm(t('markAllOthersReadConfirm'), t('markAsRead'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(run).catch(() => scroll.value?.refreshList())
}

function jumpContent(email) {
  emailStore.contentData.email = emailStore.toContentEmail(email)
  emailStore.contentData.delType = 'logic'
  emailStore.contentData.showUnread = true
  emailStore.contentData.showStar = true
  emailStore.contentData.showReply = true
  router.push({name: 'content', params: {mailbox: 'inbox'}})
}

// 推送到达：非「全部收取」时忽略其它账号的信。
function onWsMessage(event) {
  if (event?.type === 'read') {
    if (event.all) {
      scroll.value?.refreshList();
      return;
    }
    const ids = new Set((event.emailIds || []).map(String));
    scroll.value?.emailList?.forEach(item => {
      if (ids.has(String(item.emailId))) item.unread = 1;
    });
    return;
  }
  const allReceive = accountStore.currentAccount.allReceive
  if (!allReceive && event?.accountId != null && Number(event.accountId) !== Number(accountStore.currentAccountId)) {
    return
  }
  // 已读视图下新邮件不该出现，忽略增量推送
  if (emailStore.searchParams.readStatus === 1) return
  schedulePullLatest()
}

// 短时间多条推送合并成一次补拉。
function schedulePullLatest() {
  if (pullTimer) {
    window.clearTimeout(pullTimer)
  }
  pullTimer = window.setTimeout(() => {
    pullTimer = null
    void pullLatest()
  }, 150)
}

// 按当前列表最新 id 拉取之后的新邮件并插入。
async function pullLatest() {
  const searchParams = emailStore.searchParams
  if (searchParams.text || searchParams.startDate || searchParams.endDate) {
    return
  }

  if (scroll.value.firstLoad) {
    return
  }

  const latestId = scroll.value.latestEmail?.emailId
  const accountId = accountStore.currentAccountId
  const allReceive = scroll.value.latestEmail?.allReceive

  if (accountId !== scroll.value.latestEmail?.reqAccountId) {
    return
  }

  try {
    const list = await emailLatest(latestId, accountId, allReceive, listScope());

    if (accountId !== accountStore.currentAccountId || allReceive !== accountStore.currentAccount.allReceive) {
      return
    }

    if (list.length > 0) {
      emailStore.applyFullList(list)

      for (let email of list) {

        email.reqAccountId = accountId;
        email.allReceive = allReceive;

        if (!existIds.has(email.emailId)) {

          existIds.add(email.emailId)
          scroll.value.addItem(email)

          await sleep(50)
        }

      }

    }
  } catch (e) {
    if (e.code === 401 || e.code === 403) {
      settingStore.settings.autoRefresh = 1;
      inboxWs.sync();
    }
    console.error(e)
  }
}

function addStar(email) {
  emailStore.starScroll?.addItem(email)
}

function cancelStar(email) {
  emailStore.starScroll?.deleteEmail([email.emailId])
}

function getEmailList(emailId, size) {
  const accountId =  accountStore.currentAccountId;
  const allReceive = accountStore.currentAccount.allReceive;
  return emailStore.fetchList(full =>
    emailList(accountId, allReceive, emailId, 0, size, 0, full, emailStore.searchParams, listScope())
  ).then(data => {
    data.latestEmail.reqAccountId = accountId;
    data.latestEmail.allReceive = allReceive;
    return data;
  })
}

</script>
<style>
.icon {
  cursor: pointer;
}
</style>
