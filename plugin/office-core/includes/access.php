<?php
/**
 * Проверки доступа. Все проверки чтения проекта идут через office_can_read_project().
 *
 * @package Office\Core
 */

defined( 'ABSPATH' ) || exit;

/**
 * Может ли пользователь менять данные офиса.
 *
 * @param int|null $user_id Пользователь; по умолчанию текущий.
 */
function office_can_manage( ?int $user_id = null ): bool {
	$user_id = $user_id ?? get_current_user_id();
	return $user_id > 0 && user_can( $user_id, 'office_manage' );
}

/**
 * Может ли пользователь читать проект.
 *
 * @param int $user_id    Пользователь.
 * @param int $project_id Корень проекта.
 */
function office_can_read_project( int $user_id, int $project_id ): bool {
	if ( $user_id <= 0 || $project_id <= 0 ) {
		return false;
	}
	if ( user_can( $user_id, 'office_manage' ) ) {
		return true;
	}
	if ( ! user_can( $user_id, 'office_read' ) ) {
		return false;
	}

	global $wpdb;
	$table = Office\Core\Schema::table( 'project_members' );

	// phpcs:ignore WordPress.DB.DirectDatabaseQuery
	return (bool) $wpdb->get_var(
		$wpdb->prepare(
			"SELECT 1 FROM $table WHERE project_id = %d AND user_id = %d LIMIT 1", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$project_id,
			$user_id
		)
	);
}
