"""已校验的拆镜进展存到本机；完成时只合并原作品的导演单。由 server.lock 串行调用。"""
import hashlib
import json
import re
from project_store import Conflict, read, write


def plan_hash(plan):
    raw=json.dumps(plan,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()
    return hashlib.sha256(raw).hexdigest()


class OutlineStore:
    def __init__(self,root,projects):
        self.root=root
        self.projects=projects

    def context(self,scope,request):
        project,episode,_=scope
        data=read(self.projects.episode(project,episode))['data'] or {}
        script=request['script'].strip()
        local=request.get('localSettings','').strip()
        if not self.same_text(data,script,local):
            raise Conflict('作品中的剧本或设定与本次提交不同，请保存当前剧本后再生成。')
        return dict(scope=list(scope),script=script,local=local,settings=request['settings'],
                    rulesVersion=request['rulesVersion'],basePlan=plan_hash(data.get('planDraft')))

    @staticmethod
    def same_text(data,script,local):
        return ((data.get('scriptDraft',data.get('script')) or '').strip()==script
            and (data.get('settingsDraft',data.get('settings')) or '').strip()==local)

    def remember(self,job,record):
        write(self.root/(job+'.json'),record)
        if record['state'] in ('done','error'):
            (self.root/'处理中'/job).unlink(missing_ok=True)

    def pending(self):
        return [p.name for p in (self.root/'处理中').glob('*') if re.fullmatch('[0-9a-f]{12}',p.name)]

    def latest(self,scope):
        if not scope:return None
        try:return read(self.root/'索引'/scope[0]/scope[1]/(scope[2]+'.json'))['job']
        except FileNotFoundError:return None

    def register(self,job,record):
        project,episode,sig=record['source']['scope']
        self.remember(job,record)
        write(self.root/'处理中'/job,True)
        write(self.root/'索引'/project/episode/(sig+'.json'),{'job':job})

    def fetch(self,job):
        if not job or not re.fullmatch('[0-9a-f]{12}',job):return None
        try:return read(self.root/(job+'.json'))
        except FileNotFoundError:return None

    def finish(self,job,record):
        """先有完整结果日志，再写作品。中途重启可重复执行同一次合并。"""
        origin=record['source'];project,episode,sig=origin['scope']
        try:
            path=self.projects.episode(project,episode)
            wrapper=read(path)
            data=wrapper['data'] or {}
            saved=wrapper.get('outlineMerge',{})
            if saved.get('job')==job or (data.get('planDraft') or {}).get('job')==job:
                # 作品已写盘。若用户此后又手改同一个 job 的导演单，用作品中的最新版本。
                record['value']=data['planDraft']['outline']
                result={'revision':wrapper['revision'],'baseRevision':saved.get('baseRevision',wrapper['revision'])}
            else:
                current_settings=self.projects.director_settings(project,origin['rulesVersion'],origin['local'])
                if (self.latest(origin['scope'])!=job or current_settings!=origin['settings'] or
                    not self.same_text(data,origin['script'],origin['local']) or
                    plan_hash(data.get('planDraft'))!=origin['basePlan']):
                    raise Conflict('剧本、设定或导演单已更新。本次结果已存档，原作品保留当前修改。')
                result={'baseRevision':wrapper['revision'],'revision':wrapper['revision']+1}
                data['planDraft']={'job':job,'script':origin['script'],'settings':origin['settings'],
                                   'rulesVersion':origin['rulesVersion'],'outline':record['value']}
                # 元数据和导演单在同一次文件替换中落盘，其他字段沿用此刻的最新工程。
                write(path,dict(revision=result['revision'],data=data,outlineMerge={
                    'job':job,'baseRevision':result['baseRevision'],'basePlan':origin['basePlan']}))
            record.update(state='done',saved=result)
            for key in ('reason','canRetrySave','message'):record.pop(key,None)
        except (ValueError,FileNotFoundError):
            record.update(state='error',reason='source_changed',canRetrySave=False,
                          message='作品、剧本、设定或导演单已更新。本次拆镜结果已归档，原作品保留当前修改。')
        except OSError:
            record.update(state='error',reason='save_failed',canRetrySave=True,
                          message='导演单已生成，写入作品失败。请检查磁盘空间或写入权限后重试保存。')
        self.remember(job,record)

    def save_episode(self,request,validate):
        """后台只改了导演单，允许原窗口安全合并一次；普通多窗口冲突照常检查。"""
        try:return self.projects.act(request,validate)
        except Conflict:
            # 旧版页面无法接收并合并新导演单，仍要求刷新，以免下次自动保存时盖掉结果。
            if request.get('acceptOutlinePatch') is not True:raise
            path=self.projects.episode(request['project'],request['episode'])
            wrapper=read(path)
            merge=wrapper.get('outlineMerge') or {}
            plan=(wrapper['data'] or {}).get('planDraft')
            if (merge and request.get('revision')==merge['baseRevision'] and
                wrapper['revision']==merge['baseRevision']+1):
                incoming=request['data'].get('planDraft')
                if plan_hash(incoming)==merge['basePlan'] or incoming==plan:
                    updated={**request,'revision':wrapper['revision'],'data':{**request['data'],'planDraft':plan}}
                    return {**self.projects.act(updated,validate),'outlinePatch':plan}
            raise
