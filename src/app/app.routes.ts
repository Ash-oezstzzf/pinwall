import { Routes } from '@angular/router';
import { HomePage } from './home/home-page';

export const routes: Routes = [
  { path: '', component: HomePage, title: 'Pinwall: a live board for teams, peer to peer' },
  {
    path: 'b/:boardId',
    loadComponent: () => import('./board/board-page').then((m) => m.BoardPage),
    title: 'Board · Pinwall',
  },
  {
    path: '**',
    loadComponent: () => import('./not-found-page').then((m) => m.NotFoundPage),
    title: 'Not found · Pinwall',
  },
];
