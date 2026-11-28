/*
 * classifierd: occupant classifier service on QNX OS 8.0.
 *
 * Registers the name "lifeline-classifier" with name_attach() and answers each radar window sent with
 * MsgSend() by the arbiter. QNX's priority inheritance runs this server at the arbiter's priority while it
 * serves the request, so classification cannot be delayed by lower-priority work.
 */
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>

#include "../core/classifier.h"
#include "lifeline_msg.h"

int main(void) {
    name_attach_t *att = name_attach(NULL, LL_CLASSIFIER_NAME, 0);
    if (!att) {
        perror("classifierd: name_attach");
        return 1;
    }
    printf("classifierd: serving /dev/name/local/%s\n", LL_CLASSIFIER_NAME);
    fflush(stdout);
    for (;;) {
        ll_msg_classify req;
        int rcvid = MsgReceive(att->chid, &req, sizeof req, NULL);
        if (rcvid == -1) continue;
        if (rcvid == 0) continue; /* pulse */
        if (req.hdr.type == _IO_CONNECT) {
            MsgReply(rcvid, EOK, NULL, 0);
            continue;
        }
        if (req.hdr.type != LL_MSG_CLASSIFY) {
            MsgError(rcvid, ENOSYS);
            continue;
        }
        ll_msg_class_reply rep;
        rep.result = ll_classify(req.wave);
        MsgReply(rcvid, EOK, &rep, sizeof rep);
    }
}
