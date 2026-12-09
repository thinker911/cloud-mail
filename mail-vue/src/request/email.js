import http from '@/axios/index.js';

export function emailList(accountId, allReceive, emailId, timeSort, size, type, full, searchParams = {}, scope) {
    const {type: searchType, text, startDate, endDate, readStatus} = searchParams
    return http.get('/email/list', {params: {accountId, allReceive, emailId, timeSort, size, type, full, searchType, text, startDate, endDate, readStatus, scope}})
}

export function emailDelete(emailIds) {
    return http.delete('/email/delete?emailIds=' + emailIds)
}

export function emailLatest(emailId, accountId, allReceive, scope) {
    return http.get('/email/latest', {params: {emailId, accountId, allReceive, scope}, noMsg: true, timeout: 35 * 1000})
}

export function emailRead(emailIds) {
    return http.put('/email/read', {emailIds})
}

export function emailReadByAdmin(emailIds) {
    return http.put('/email/readByAdmin', {emailIds})
}

export function emailReadAll(accountId, allReceive, type, scope) {
    return http.put('/email/readAll', {accountId, allReceive, type, scope})
}

export function emailTranslate(text) {
    return http.post("/email/translate", {text}, {noMsg: true, timeout: 120 * 1000})
}

export function emailSend(form,progress) {
    return http.post('/email/send', form,{
        onUploadProgress: (e) => {
            progress(e)
        },
        noMsg: true
    })
}
