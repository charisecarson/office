<?php
/**
 * Экран проекта: статистика внизу страницы (макет `project.*`, шаг 10.3).
 *
 * @package Office\App
 */

defined( 'ABSPATH' ) || exit;

/**
 * Линейный график «закрыто по неделям» (SVG 200 × 80). Недели до начала счёта рисуются бледными, подпись — день начала недели.
 *
 * @param list<array{start:string,n:int,nodata:bool}> $weeks Недели от старой к текущей.
 */
function office_weeks_chart( array $weeks ): string {
	$count = count( $weeks );
	if ( $count < 2 ) {
		return '';
	}
	$x0  = 8;
	$x1  = 192;
	$y0  = 64;
	$top = 14;
	$max = max( 3, max( array_column( $weeks, 'n' ) ) );
	$pts = array();
	foreach ( $weeks as $i => $week ) {
		$pts[] = array( $x0 + $i * ( $x1 - $x0 ) / ( $count - 1 ), $y0 - $week['n'] / $max * ( $y0 - $top ) );
	}
	$line = '';
	foreach ( $pts as $i => $p ) {
		$line .= ( $i ? 'L' : 'M' ) . sprintf( '%.1f %.1f', $p[0], $p[1] );
	}
	$label = array();
	$svg   = sprintf( '<path d="M%d %dH%d" stroke="var(--lane-2)"/><path d="%sL%d %dL%d %dZ" fill="var(--ink-3)" opacity=".13"/><path d="%s" fill="none" stroke="var(--ink-3)" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>', $x0, $y0, $x1, $line, $x1, $y0, $x0, $y0, $line );
	foreach ( $pts as $i => $p ) {
		$last    = $count - 1 === $i;
		$label[] = ( $weeks[ $i ]['nodata'] ? '' : gmdate( 'd.m', strtotime( $weeks[ $i ]['start'] . ' UTC' ) ) . ' — ' . $weeks[ $i ]['n'] );
		$svg    .= $last
			? sprintf( '<circle cx="%.1f" cy="%.1f" r="4" fill="var(--solid)"/>', $p[0], $p[1] )
			: sprintf( '<circle cx="%.1f" cy="%.1f" r="3" fill="var(--surface)" stroke="var(--ink-3)" stroke-width="1.8"%s/>', $p[0], $p[1], $weeks[ $i ]['nodata'] ? ' opacity=".4"' : '' );
		$svg    .= sprintf(
			'<text x="%.1f" y="77" text-anchor="middle" font-size="9" fill="var(--ink-3)" font-family="Jost,sans-serif"%s>%s</text>',
			$last ? $p[0] - 6 : $p[0],
			$weeks[ $i ]['nodata'] ? ' opacity=".5"' : '',
			esc_html( gmdate( 'j.n', strtotime( $weeks[ $i ]['start'] . ' UTC' ) ) )
		);
	}
	$aria = 'Закрыто задач по неделям: ' . implode( ', ', array_filter( $label ) );
	return '<svg class="lchart" viewBox="0 0 200 80" role="img" aria-label="' . esc_attr( $aria ) . '">' . $svg . '</svg>';
}

/**
 * Статистика проекта: «Задачи» (кольцо и легенда по статусам), «Закрыто по неделям» (число за неделю, срок проекта, график)
 * и красная плашка «Просрочено». Кольцо, легенда и плашка пересчитываются скриптом при правках; график и число за неделю —
 * по данным журнала активности при загрузке страницы.
 *
 * @param array<string,mixed>                $project Проект.
 * @param list<array<string,mixed>>          $dirs    Направления с задачами.
 */
function office_project_stats( array $project, array $dirs ): void {
	$by    = array_fill_keys( array_keys( OFFICE_APP_STATUSES ), 0 );
	$late  = 0;
	$total = 0;
	$today = wp_date( 'Y-m-d' );
	foreach ( $dirs as $dir ) {
		foreach ( $dir['children'] as $task ) {
			++$by[ $task['status'] ];
			++$total;
			if ( 'done' !== $task['status'] && ! empty( $task['due_on'] ) && $task['due_on'] < $today ) {
				++$late;
			}
		}
	}
	$activity = Office\Core\Activity::weeks( (int) $project['id'], 6 );
	$week     = (int) $activity['weeks'][ count( $activity['weeks'] ) - 1 ]['n'];
	$partial  = $activity['since'] > $activity['weeks'][0]['start'];

	$due   = (string) ( $project['due_on'] ?? '' );
	$badge = '';
	if ( preg_match( '/^\d{4}-\d{2}-\d{2}$/', $due ) ) {
		$days  = (int) round( ( strtotime( $due . ' UTC' ) - strtotime( $today . ' UTC' ) ) / DAY_IN_SECONDS );
		$text  = $days > 0 ? 'До срока: ' . office_count( $days, 'день', 'дня', 'дней' ) : ( 0 === $days ? 'Срок проекта — сегодня' : 'Срок прошёл ' . office_count( -$days, 'день', 'дня', 'дней' ) . ' назад' );
		$badge = sprintf( '<span class="badge %s" data-project-left>%s</span>', $days >= 0 ? 'badge--free' : 'badge--late', esc_html( $text ) );
	}
	?>
	<div class="stats stats--p<?php echo $late ? '' : ' stats--2'; ?>" data-stats role="group" aria-label="Статистика проекта">
		<section class="pc" aria-label="Задачи">
			<h2 class="pc__l">Задачи</h2>
			<div class="pc__row">
				<span data-stats-donut>
				<?php
				echo office_donut( // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
					office_status_segments( $by ),
					$total ? round( 100 * $by['done'] / $total ) . '%' : '0%'
				);
				?>
				</span>
				<ul class="lg">
					<?php foreach ( array( 'deadline', 'in_progress', 'queued', 'paused', 'none', 'done' ) as $office_k ) : ?>
						<li><span class="st-dot" data-status="<?php echo esc_attr( $office_k ); ?>"></span><?php echo esc_html( OFFICE_APP_STATUSES[ $office_k ] ); ?><b data-stat="<?php echo esc_attr( $office_k ); ?>"><?php echo (int) $by[ $office_k ]; ?></b></li>
					<?php endforeach; ?>
				</ul>
			</div>
		</section>
		<section class="pc" aria-label="Закрыто по неделям">
			<h2 class="pc__l">Закрыто по неделям</h2>
			<div class="pc__row">
				<div class="pc__sum">
					<div class="pc__big"><?php echo (int) $week; ?><i>за эту неделю</i></div>
					<?php echo $badge; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				</div>
				<?php echo office_weeks_chart( $activity['weeks'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			</div>
			<?php if ( $partial ) : ?>
				<p class="pc__note">Счёт идёт с <?php echo esc_html( office_short_date( $activity['since'] ) ); ?>: раньше данных нет.</p>
			<?php endif; ?>
		</section>
		<button class="pc pc--red" type="button" data-overdue-show aria-pressed="false"<?php echo $late ? '' : ' hidden'; ?>>
			<span class="pc__l">Просрочено</span>
			<span class="pc__big" data-stat="late"><?php echo (int) $late; ?></span>
			<span class="pc__s" data-overdue-text>Показать список</span>
			<span class="pc__go"><?php echo office_icon( 'arrow' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
		</button>
	</div>
	<?php
}

/**
 * Основные вкладки проекта («Задачи», «Канбан», «Информация»): ключ => название, адрес, значок.
 *
 * @param int $project_id Проект.
 * @return array<string,array{0:string,1:string,2:string}>
 */
function office_project_main_tabs( int $project_id ): array {
	$base  = home_url( '/project/' . $project_id . '/' );
	$names = Office\Core\Tools::tab_prefs( $project_id )['names'];
	return array(
		'tasks' => array( $names['tasks'] ?? 'Задачи', $base, 'list-tree' ),
		'board' => array( $names['board'] ?? 'Канбан', $base . 'board/', 'kanban' ),
		'wall'  => array( $names['wall'] ?? 'Информация', $base . 'wall/', 'info' ),
	);
}

/**
 * Весь ряд вкладок проекта в порядке показа: основные, страницы-инструменты, «Файлы». Общий для страниц проекта и страницы задачи.
 * Элемент: название, адрес, значок, ключ инструмента (или null), показывается ли вкладка в проекте.
 *
 * @param array<string,mixed> $project Проект.
 * @return array<string,array{0:string,1:string,2:string,3:?string,4:bool}>
 */
function office_project_tabs( array $project ): array {
	$pid    = (int) $project['id'];
	$base   = home_url( '/project/' . $pid . '/' );
	$hidden = Office\Core\Tools::hidden_tabs( $pid );
	$tabs   = array();
	foreach ( office_project_main_tabs( $pid ) as $key => $tab ) {
		$tabs[ $key ] = array( $tab[0], $tab[1], $tab[2], null, ! in_array( $key, $hidden, true ) );
	}
	// Страницы-инструменты: вкладка у каждой страницы реестра, у выключенных в проекте скрыта.
	$titles = Office\Core\Tools::tab_titles( $pid );
	foreach ( Office\Core\Tools::for_project( $pid ) as $tool ) {
		$tabs[ 'tool:' . $tool['key'] ] = array( $titles[ $tool['key'] ] ?? $tool['title'], $base . 'tool/' . $tool['key'] . '/', $tool['icon'], $tool['key'], $tool['enabled'] );
	}
	// «Файлы» включаются в настройках проекта (по умолчанию выключены, DECISIONS № 882) и стоят в конце ряда.
	$prefs          = Office\Core\Tools::tab_prefs( $pid );
	$extra          = $project['tabs'] ?? array( 'talk' => false, 'files' => false );
	$tabs['files']  = array( $prefs['names']['files'] ?? 'Файлы', $base . 'files/', 'clip', null, ! empty( $extra['files'] ) );
	if ( $prefs['order'] ) {
		$ordered = array();
		foreach ( $prefs['order'] as $k ) {
			if ( isset( $tabs[ $k ] ) ) {
				$ordered[ $k ] = $tabs[ $k ];
				unset( $tabs[ $k ] );
			}
		}
		$tabs = $ordered + $tabs;
	}
	return $tabs;
}

/**
 * Ссылки ряда вкладок проекта. На страницах проекта выключенные вкладки остаются с hidden (окно настроек их показывает),
 * на странице задачи ($only_shown) их в разметке нет. Активная вкладка получает aria-current: «page» на своей странице,
 * «location» на странице задачи (раздел, в котором лежит задача).
 *
 * @param array<string,array{0:string,1:string,2:string,3:?string,4:bool}> $tabs       Ряд из office_project_tabs().
 * @param string                                                            $current    Ключ активной вкладки.
 * @param string                                                            $aria       Значение aria-current.
 * @param bool                                                              $only_shown Не выводить выключенные.
 * @param array<string,string>                                              $slots      Готовая разметка вместо ссылки по ключу вкладки (на странице задачи «Задачи» заменена вкладкой «Посты задачи»); выводится всегда.
 */
function office_project_tab_links( array $tabs, string $current, string $aria = 'page', bool $only_shown = false, array $slots = array() ): void {
	foreach ( $tabs as $key => $tab ) {
		if ( isset( $slots[ $key ] ) ) {
			echo $slots[ $key ]; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			continue;
		}
		if ( $only_shown && ! $tab[4] ) {
			continue;
		}
		printf(
			'<a class="navg__a" href="%s"%s %s data-tab-order-key="%s"%s>%s<span>%s</span></a>',
			esc_url( $tab[1] ),
			$key === $current ? ' aria-current="' . esc_attr( $aria ) . '"' : '',
			null !== $tab[3] ? 'data-tool-tab="' . esc_attr( $tab[3] ) . '"' : 'data-main-tab="' . esc_attr( $key ) . '"',
			esc_attr( $key ),
			$tab[4] ? '' : ' hidden',
			office_icon( $tab[2] ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			esc_html( $tab[0] )
		);
	}
}
