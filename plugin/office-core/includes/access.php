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

/**
 * Может ли пользователь читать узел (проект, направление, задачу). office_manage — любой узел своего списка проектов; клиент —
 * узел читаемого проекта, который не в архиве и не закрыт от клиентов: сам не скрыт и не лежит в скрытом (№ 284).
 *
 * @param int                                 $user_id Пользователь.
 * @param array<string,mixed>                 $node    Строка узла (Nodes::row()).
 * @param array<int,array<string,mixed>>|null $map     Узлы проекта, если уже загружены.
 */
function office_can_read_node( int $user_id, array $node, ?array $map = null ): bool {
	if ( ! office_can_read_project( $user_id, (int) $node['project_id'] ) ) {
		return false;
	}
	if ( user_can( $user_id, 'office_manage' ) ) {
		return true;
	}
	return ! Office\Core\Nodes::is_hidden( $node, $map ) && ! Office\Core\Nodes::is_client_closed( $node, $map );
}

/**
 * Может ли пользователь читать заметку или карточку. office_manage — всё. Клиент — только заметки задач и проекта, отмеченные
 * «виден клиенту», в проекте, который он читает, не в архиве и не в скрытом от клиентов узле. Карточки сводной и справочник клиенту не открываются.
 *
 * @param int                 $user_id Пользователь.
 * @param array<string,mixed> $note    Строка заметки (Notes::row()).
 */
function office_can_read_note( int $user_id, array $note ): bool {
	if ( $user_id <= 0 ) {
		return false;
	}
	if ( user_can( $user_id, 'office_manage' ) ) {
		return true;
	}
	if ( 'task' !== $note['scope'] || empty( $note['client_visible'] ) || ! office_can_read_project( $user_id, (int) $note['project_id'] ) ) {
		return false;
	}
	$node = Office\Core\Nodes::row( (int) $note['node_id'] );
	return $node && office_can_read_node( $user_id, $node );
}

/**
 * Проекты, которые пользователь может читать: null — все, иначе список id (для фильтра в запросах; проверка отдельного
 * проекта по-прежнему идёт через office_can_read_project()).
 *
 * @param int $user_id Пользователь.
 * @return int[]|null
 */
function office_readable_project_ids( int $user_id ): ?array {
	if ( $user_id <= 0 ) {
		return array();
	}
	if ( user_can( $user_id, 'office_manage' ) ) {
		return null;
	}
	if ( ! user_can( $user_id, 'office_read' ) ) {
		return array();
	}

	global $wpdb;
	$table = Office\Core\Schema::table( 'project_members' );

	// phpcs:ignore WordPress.DB.DirectDatabaseQuery
	$ids = $wpdb->get_col( $wpdb->prepare( "SELECT project_id FROM $table WHERE user_id = %d", $user_id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	return array_map( 'intval', $ids ? $ids : array() );
}
