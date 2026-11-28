import css from './work-robot.css';

export function workRobotMarkup(){
 if(!document.querySelector('style[data-work-robot]')){
  const style=document.createElement('style');style.dataset.workRobot='';style.textContent=css;document.head.append(style);
 }
 return '<span class="workRobot" aria-hidden="true"><i></i><b></b></span>';
}
