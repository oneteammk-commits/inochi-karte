-- 第11段階を止める（第10段階の「登録の削除で写真も消す」は、そのまま動く）
select cron.unschedule('sitte-daily-cleanup');
-- この仕組みが削除待ちに入れた分も止める
delete from sitte_private.photo_delete_queue where path in (select path from sitte_private.photo_unused);
truncate sitte_private.photo_unused;
