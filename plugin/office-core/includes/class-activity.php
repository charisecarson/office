<?php
/**
 * Активность: сколько задач и подзадач сделано по дням (шаг 10.2; ТЗ, 11.13).
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared -- своя таблица, имя из Schema::table().

/**
 * Журнал «задача стала Готово»: строка на задачу и день. Возврат из «Готово» в тот же день стирает строку, поэтому
 * переключение туда-сюда число не раздувает; возврат в другой день прежний день не трогает. Прошлого до выпуска схемы 20
 * нет: счёт идёт от дня обновления (опция `office_activity_since`), раньше этого дня данных нет, и в средних они не
 * участвуют. Создание задачи сразу «Готово» и импорт не считаются: это не работа.
 */
final class Activity {

	private const OPTION = 'office_activity_since';

	/**
	 * Фиксирует день, с которого идёт счёт. Вызывается при обновлении схемы до 20 и при первой установке.
	 */
	public static function start(): void {
		add_option( self::OPTION, Calendar::today(), '', false );
	}

	/**
	 * День, с которого идёт счёт.
	 */
	public static function since(): string {
		$value = (string) get_option( self::OPTION, '' );
		$date  = Calendar::date( $value );
		if ( null === $date ) {
			self::start();
			return Calendar::today();
		}
		return $date;
	}

	/**
	 * Записывает или стирает отметку «сделано» задачи за сегодня.
	 *
	 * @param int  $user_id Кто сменил статус.
	 * @param int  $node_id Задача или подзадача.
	 * @param bool $done    true — стала «Готово», false — вышла из «Готово».
	 */
	public static function record( int $user_id, int $node_id, bool $done ): void {
		global $wpdb;
		$table = Schema::table( 'activity' );
		$day   = Calendar::today();
		if ( $done ) {
			$wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO $table (user_id, node_id, day, created_at) VALUES (%d, %d, %s, %s)", $user_id, $node_id, $day, Schema::now() ) );
			return;
		}
		$wpdb->query( $wpdb->prepare( "DELETE FROM $table WHERE node_id = %d AND day = %s", $node_id, $day ) );
	}

	/**
	 * Сделано в проекте по неделям: последние $count недель (понедельник — воскресенье), последняя — текущая. Недели
	 * целиком до начала счёта помечены `nodata`. Считаются задачи и подзадачи проекта, в том числе из архива.
	 *
	 * @param int $project_id Проект.
	 * @param int $count      Число недель.
	 * @return array{since:string,weeks:list<array{start:string,n:int,nodata:bool}>}
	 */
	public static function weeks( int $project_id, int $count = 6 ): array {
		global $wpdb;
		$table = Schema::table( 'activity' );
		$nodes = Schema::table( 'nodes' );
		$today = Calendar::today();
		$since = self::since();
		$first = Calendar::add( $today, -Calendar::weekday( $today ) - ( $count - 1 ) * 7 );

		$rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT a.day AS day, COUNT(*) AS n FROM $table a JOIN $nodes n ON n.id = a.node_id WHERE n.project_id = %d AND a.day BETWEEN %s AND %s GROUP BY a.day",
				$project_id,
				$first,
				$today
			),
			ARRAY_A
		);
		$by   = array_column( $rows ? $rows : array(), 'n', 'day' );

		$weeks = array();
		for ( $w = 0; $w < $count; $w++ ) {
			$start = Calendar::add( $first, $w * 7 );
			$n     = 0;
			for ( $d = 0; $d < 7; $d++ ) {
				$n += (int) ( $by[ Calendar::add( $start, $d ) ] ?? 0 );
			}
			$weeks[] = array(
				'start'  => $start,
				'n'      => $n,
				'nodata' => Calendar::add( $start, 6 ) < $since,
			);
		}
		return array(
			'since' => $since,
			'weeks' => $weeks,
		);
	}
}
